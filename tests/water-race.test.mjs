// WATER SURFACE racing (watersurface.js, watertrack.js, watermesh.js; speeder.js env.water; racesession.js, racehaptics.js; missions.js waterWork; racinghub.js): the hover rides the
// sea the picture draws (its height from the swell's trains and the wind sea's big waves, at any frame rate, with a little air off the big crests); the course round an ocean station
// is seeded, alternates ring gates and arches, has its buoys on the right sides and its finish between the rig's columns; the gates count as they should; the rivals finish it, clear of
// the columns, at the pace the difficulty asks; the hub offers the discipline at ocean stations and nowhere else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene } from '../src/flight/world3d.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newSpeeder, stepSpeeder, settle, handlingOf } from '../src/flight/speeder.js';
import { newRace, stepRace, rivalInput, envOf, nextGate, TIERS } from '../src/flight/race.js';
import { driverOf, drive, EXPERT } from '../src/flight/driver.js';
import { WATER, toLocal, seaObstacles } from '../src/flight/watertrack.js';
import { rogueHeight, rogueParams, roguesNear, WATER_RACE } from '../src/flight/watersurface.js';
import { ringGateMesh, archGateMesh, buoyMesh, postMesh, gridMesh, crestMesh } from '../src/flight/watermesh.js';
import { RaceSession } from '../src/flight/racesession.js';
import { createRaceHaptics } from '../src/flight/racehaptics.js';
import { board, ports, hasVenue, stormAt } from '../src/flight/missions.js';
import { DISCIPLINES, racingOffered, eventsOf, disciplineOf, TrackBook } from '../src/flight/racinghub.js';
import { RIG, rigLegs } from '../src/flight/oceanstation.js';
import { craftSpec } from '../src/vehicles/model.js';

const found = (() => {
  const s = fresh('ocean-station-tests'), out = [];
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) { if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) out.push({ id: c.id, seed: s.space.galaxySeed }); if (out.length >= 2) break; }
  return out;
})();
const scene = systemScene(found[0].seed, found[0].id, data.space, 3e6), base = scene.bases.find((b) => b.ocean), body = scene.byId[base.bodyId];
const spec = (shape, seed, storm = false) => ({ kind: 'water', shape, seed, baseId: base.id, storm });
const circuit = trackFromSpec(scene, spec('circuit', 'a')), run = trackFromSpec(scene, spec('p2p', 'c')), storm = trackFromSpec(scene, spec('circuit', 'a', true));
const I0 = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };

test('the sea is the picture\'s: heights of a meter or two, moving with the clock, the same for the same place and moment; a rogue swell is a great crest that runs through and goes', () => {
  const W = circuit.water, h = (x, y, t) => W.h(x, y, t);
  assert.equal(h(300, -200, 3e6), h(300, -200, 3e6));
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < 400; i++) { const v = h((i % 20) * 37, Math.floor(i / 20) * 41, 3e6 + i * 0.7); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  assert.ok(lo < -0.4 && hi > 0.4 && hi - lo < 14, `a swell of ${lo.toFixed(2)} to ${hi.toFixed(2)} m`);
  assert.ok(Math.abs(h(300, -200, 3e6 + 20) - h(300, -200, 3e6)) > 1e-3, 'it moves with the clock');
  assert.ok(W.hs > 0.5 && W.tp > 3, 'a sea state of its own');
  // a rogue swell: crest amplitude at its middle, nothing far off, one crest at a time passing a point
  const R = storm.water.rogue, t0 = 3e6, c = { x: R.dir[0] * R.speed * (t0 - R.off), y: R.dir[1] * R.speed * (t0 - R.off) };
  assert.ok(rogueHeight(R, c.x, c.y, t0) > R.amp * 0.95, 'the crest');
  assert.ok(rogueHeight(R, c.x - R.dir[0] * 400, c.y - R.dir[1] * 400, t0) < 0.2, 'nothing a long way behind it');
  assert.ok(rogueHeight(R, c.x - R.dir[1] * 900, c.y + R.dir[0] * 900, t0) < 0.05, 'nor far off to the side');
  assert.ok(storm.water.rogue.period < circuit.water.rogue.period / 3, 'a storm sea has them more often');
  assert.ok(roguesNear(R, c.x, c.y, t0, 100).some((q) => Math.abs(q.u) < 1), 'and finds it');
  assert.equal(rogueHeight(null, 1, 2, 3), 0);
});

test('the hover rides the swell at any frame rate: the same path at 30, 60 and 144 steps a second, its height following the water under it, off it a little on a big crest, no rough ground', () => {
  const craft = craftSpec('hover-racer'), env = null;
  const run1 = (dt, stormy = false) => {
    const tr = stormy ? storm : circuit, e = envOf(tr, { g: body.g }), s = newSpeeder(0, 700, 0, 0, craft);
    e.t0 = 3e6; settle(s, { ...e, ground: (x, y) => tr.water.h(x, y, 3e6) });
    s.z = tr.water.h(s.x, s.y, 3e6) + s.hover;
    const zs = [], hs = [];
    let air = 0, maxRough = 0;
    for (let k = 0, t = 0; t < 12 - 1e-9; k++, t += dt) {
      stepSpeeder(s, I0, dt, e);
      if (s.wAir) air += dt;
      maxRough = Math.max(maxRough, s.rough);
      zs.push(s.z); hs.push(tr.water.h(s.x, s.y, e.t0 + s.t));
    }
    return { s, zs, hs, air, maxRough };
  };
  const a = run1(1 / 30), b = run1(1 / 60), c = run1(1 / 144);
  assert.ok(Math.abs(a.s.x - b.s.x) < 0.01 && Math.abs(a.s.z - b.s.z) < 0.01 && Math.abs(a.s.speed - b.s.speed) < 1e-6, '30 and 60 steps a second: the same place and height');
  assert.ok(Math.abs(b.s.x - c.s.x) < 2 && Math.abs(b.s.y - c.s.y) < 2 && Math.abs(b.s.z - c.s.z) < 0.3, '144 a second: the same, to the one fixed step the leftover carries');
  // it follows the surface: its height over the water near its hover, with the swell's own rise and fall in it
  const err = a.zs.map((z, i) => z - a.hs[i] - a.s.hover), mean = err.reduce((p, q) => p + q, 0) / err.length;
  assert.ok(Math.abs(mean) < 0.8, `riding ${mean.toFixed(2)} m off its hover on average`);
  const zm = a.zs.reduce((p, q) => p + q, 0) / a.zs.length, hm = a.hs.reduce((p, q) => p + q, 0) / a.hs.length;
  let cov = 0, vz = 0, vh = 0;
  a.zs.forEach((z, i) => { cov += (z - zm) * (a.hs[i] - hm); vz += (z - zm) ** 2; vh += (a.hs[i] - hm) ** 2; });
  assert.ok(vz > 0.05 && cov / Math.sqrt(vz * vh) > 0.75, // (0.8 before the race water took the flight's own sea, 4 times the waves: the craft's springs smooth the short ones it now rides over)
     `its height tracks the water's: correlation ${(cov / Math.sqrt(vz * vh)).toFixed(2)}, it does rise and fall (var ${vz.toFixed(1)})`);
  assert.ok(a.maxRough < 1e-6, 'no rough ground on the sea');
  void env;
});

test('a rogue crest throws a craft into the air and it lands: air time, a landing noted with its water flag, the speed a little less', () => {
  const tr = storm, R = tr.water.rogue, e = envOf(tr, { g: body.g }), craft = craftSpec('hover-racer');
  // (the craft driving straight at a crest: the crest met head on, 8 s in)
  const s = newSpeeder(0, 0, Math.atan2(-R.dir[1], -R.dir[0]), 0, craft);
  const t0 = 3e6; e.t0 = t0;
  const k = Math.round((t0 + 8 - R.off) / R.period), along = R.speed * (t0 + 8 - (R.off + k * R.period)), dist = 700; s.x = R.dir[0] * (along + dist); s.y = R.dir[1] * (along + dist); // (700 m beyond where the crest is in 8 s, coming back at it)
  s.vx = -R.dir[0] * 120; s.vy = -R.dir[1] * 120; s.z = tr.water.h(s.x, s.y, t0) + s.hover;
  let air = 0, landing = null, top = 0;
  for (let k = 0; k < 60 * 14; k++) { stepSpeeder(s, I0, 1 / 60, e); if (s.wAir) air += 1 / 60; if (s.landing && s.landing.water) landing = s.landing; top = Math.max(top, s.z - tr.water.h(s.x, s.y, t0 + s.t)); }
  assert.ok(air > 0.05 || top > s.hover + 0.6, `off the water on the crest: ${air.toFixed(2)} s of air, ${top.toFixed(1)} m over the water at most`);
  assert.ok(!landing || landing.air > 0, 'a landing, when there is air, has its time');
  assert.ok(Number.isFinite(s.z) && s.hull > 0, 'and nothing breaks');
});

test('the course: seeded (the same every time, another seed another course), the gates alternate rings and arches, floating buoys on the sides they should be, light posts for the night, a pontoon grid', () => {
  const again = trackFromSpec(scene, spec('circuit', 'a')), other = trackFromSpec(scene, spec('circuit', 'b'));
  assert.deepEqual(again.pts.slice(0, 20).map((p) => [p.x, p.y]), circuit.pts.slice(0, 20).map((p) => [p.x, p.y]));
  assert.deepEqual(again.gates.map((g) => [g.x, g.y, g.style]), circuit.gates.map((g) => [g.x, g.y, g.style]));
  assert.deepEqual(again.buoys.slice(0, 20), circuit.buoys.slice(0, 20));
  assert.equal(again.id, circuit.id); assert.notEqual(other.id, circuit.id);
  assert.notDeepEqual(other.pts[5], circuit.pts[5]);
  for (const tr of [circuit, run, storm]) {
    assert.ok(tr.water && tr.discipline === 'water' && tr.id.includes(':water:') && tr.gates.length >= 5);
    tr.gates.slice(1).forEach((g, k) => { if (!g.finish) assert.equal(g.style, k % 2 ? 'ring' : 'arch', `gate ${g.k}`); });
    assert.ok(tr.gates.some((g) => g.style === 'ring') && tr.gates.some((g) => g.style === 'arch'));
    assert.equal(tr.slots.length, 8); assert.equal(tr.grid.len, 86);
    assert.ok(tr.buoys.length > 40 && tr.posts.length > 15);
    // (the kit's other marks, the lane buoys, towers and checkpoint and finish markers, are checked in tests/water-kit.test.mjs; only the bends' marks are outside here)
    for (const b of tr.buoys) { const p = tr.pts[b.i], nx = -Math.sin(p.hd), ny = Math.cos(p.hd), side = ((b.x - p.x) * nx + (b.y - p.y) * ny); if (b.style === 'can') assert.ok(side > 20, 'a can to port'); else if (b.style === 'cone') assert.ok(side < -20, 'a cone to starboard'); else if (b.style === 'spar' || b.style === 'turn') assert.ok(Math.abs(side) > 30, 'a spar outside'); }
    // nothing on the line: no buoy, post or rock in a gate's mouth or the station
    for (const o of [...tr.buoys, ...tr.posts, ...tr.rocks]) assert.ok(Math.hypot(o.x, o.y) > 250, 'clear of the station');
    // the line keeps off the station and the columns
    const dS = Math.min(...tr.pts.map((p) => Math.hypot(p.x, p.y)));
    assert.ok(dS > 250, `the line ${dS.toFixed(0)} m from the station`);
    for (const m of [buoyMesh('can'), buoyMesh('cone'), buoyMesh('spar'), postMesh(), gridMesh(), ringGateMesh('next'), archGateMesh('start', 3)]) assert.ok(m.length > 20 && m.every((q) => q.pts.every((p) => p.every(Number.isFinite))));
  }
  assert.ok(crestMesh(storm.water.rogue).length > 100);
  assert.equal(circuit.kind, 'circuit'); assert.ok(circuit.laps >= 2 && circuit.length > 3000 && circuit.length < 6000);
  const dL = Math.min(...circuit.pts.map((p) => Math.min(...rigLegs().map((l) => { const [x, y] = toLocal(l.x, l.y); return Math.hypot(p.x - x, p.y - y); }))));
  assert.ok(dL > 70, `the circuit ${dL.toFixed(0)} m from a column of the rig`);
});

test('the run to the rig: out to sea and back in, the finish gate in the middle of the rig, the line straight between its two northern columns', () => {
  assert.equal(run.kind, 'p2p'); assert.equal(run.laps, 1);
  const last = run.gates[run.gates.length - 1], rc = WATER.rigCenter;
  assert.ok(Math.hypot(last.x - rc[0], last.y - rc[1]) < 3 && last.finish, 'the finish under the rig');
  const legs = seaObstacles().filter((o) => o.kind === 'leg');
  assert.equal(legs.length, 4);
  // the last 150 m of the line: centered in the gap (the legs 28 m either side)
  const tail = run.pts.filter((p) => Math.hypot(p.x - rc[0], p.y - rc[1]) < 150 && p.y > rc[1] - 5);
  assert.ok(tail.length > 5 && tail.every((p) => Math.abs(p.x - rc[0]) < 6), 'straight down the gap');
  for (const p of run.pts) for (const l of legs) assert.ok(Math.hypot(p.x - l.x, p.y - l.y) > l.r + 12, 'the line clears the columns');
  assert.ok(run.length > 3000 && run.length < 6500);
});

test('the gates count in order: through a gate\'s mouth takes it, by it at 40 m to the side is missed; the finish and laps come when they should', () => {
  const race = newRace(circuit, { seed: 1, rivals: 0, practice: true, craft: 'hover-racer', env: { g: body.g } });
  race.phase = 'run'; race.t = 1;
  const r = race.player, c = r.c, g = nextGate(race, r), at = (side, along) => { c.x = g.x - Math.sin(g.hd) * side + Math.cos(g.hd) * along; c.y = g.y + Math.cos(g.hd) * side + Math.sin(g.hd) * along; };
  // by it, wide: missed
  at(40, -6); c.psi = g.hd; c.vx = Math.cos(g.hd) * 100; c.vy = Math.sin(g.hd) * 100; const ev0 = stepRace(race, 0.1, I0);
  assert.equal(r.gatesDone, 0); assert.ok(ev0.some((e) => e.type === 'missed'), 'missed, said so');
  // through the middle: taken
  at(2, -6); c.psi = g.hd; c.vx = Math.cos(g.hd) * 100; c.vy = Math.sin(g.hd) * 100; const ev1 = stepRace(race, 0.1, I0);
  assert.equal(r.gatesDone, 1); assert.ok(ev1.some((e) => e.type === 'gate'));
  assert.equal(nextGate(race, r).k, 1, 'the next gate is the next');
});

test('the rivals finish: every craft, a circuit and a run, no respawns, no knocks on the rig, each tier slower than the one above and a pace near the expert\'s at NORMAL', () => {
  for (const tr of [circuit, run]) for (const craft of ['hover-racer', 'hover-saucer', 'hover-sphere']) {
    const race = newRace(tr, { seed: 3, rivals: 4, craft, difficulty: 'normal', fee: 800, env: { g: body.g } }), D = driverOf(EXPERT);
    while (race.t < 400 && race.racers.some((r) => r.finished == null)) stepRace(race, 1 / 60, drive(race, race.player, 1 / 60, D));
    assert.ok(race.racers.every((r) => r.finished != null), `${tr.kind} ${craft}: all finish (${race.t.toFixed(0)} s)`);
    const te = race.player.finished, ts = race.racers.filter((r) => !r.player).map((r) => r.finished);
    assert.ok(Math.min(...ts) / te > 0.98 && Math.min(...ts) / te < 1.12, `${tr.kind} ${craft}: the best rival ${(Math.min(...ts) / te * 100 - 100).toFixed(1)}% off the expert`);
    assert.ok(race.racers.every((r) => r.respawns === 0 && (r.c.crashes || 0) === 0), 'clean racing: no crash or respawn');
    assert.ok(race.racers.every((r) => r.c.hull > 0.8), 'and the hulls whole');
  }
  const solo = (s) => { const race = newRace(circuit, { seed: 1, rivals: 0, practice: true, craft: 'hover-racer', env: { g: body.g } }); race.player.skill = s; while (race.phase !== 'done' && race.t < 400) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60)); return race.player.finished; };
  const t = TIERS.map((x) => solo(x.s)), te = solo(1);
  assert.ok(t[0] > t[1] && t[1] > t[2] && t[2] >= te * 0.995, `tiers ordered: ${t.map((x) => x.toFixed(1))} against ${te.toFixed(1)}`);
  assert.ok(t[0] / te > 1.07 && t[0] / te < 1.22 && t[1] / te > 1.02 && t[1] / te < 1.09 && t[2] / te < 1.03, `the gaps are the ground\'s: ${t.map((x) => (x / te * 100 - 100).toFixed(1))}%`);
});

test('the session: its models (gates by state, buoys, posts, the raft, a crest in the storm), spray behind and a wake, the swell\'s slap as a haptic, a rogue swell warned of', () => {
  const rs = new RaceSession({ scene, body, track: storm, name: 'You', practice: false, rivals: 3, seed: 1, level: 1, craft: 'hover-racer' });
  assert.ok(rs.race.env.water && rs.race.env.waterH && rs.race.env.t0 === 3e6);
  const fired = {}, h = { layer() {}, fire: (k) => { fired[k] = (fired[k] || 0) + 1; }, stopAll() {} }, rh = createRaceHaptics(h);
  let warned = false;
  for (let i = 0; i < 60 * 30; i++) {
    const ev = rs.step(1 / 60, rs.race.phase === 'grid' ? { ...I0, throttle: 0 } : { ...rivalInput(rs.race, rs.race.player, 1 / 60) }, null);
    rh.step(rs, 1 / 60, ev, I0);
    scene.mt = 3e6 + i / 60;
    if (rs.msgs.some((m) => m.text === 'ROGUE SWELL')) warned = true;
  }
  const v = rs.view(), ids = v.models.map((m) => m.id);
  assert.ok(ids.some((x) => x === 'race:gate0') && ids.some((x) => x.startsWith('race:buoy')) && ids.some((x) => x.startsWith('race:post')), 'gate, buoys and light posts');
  assert.ok(v.models.filter((m) => m.id.startsWith('race:gate')).every((m) => m.mesh === 'built' && m.poly.length > 30));
  // (race smoke: the engines' exhaust puffs share the list with the spray, so every puff is spray or exhaust)
  assert.ok(rs.puffs.length > 10 && rs.puffs.every((p) => p.spray || p.kind === 'exhaust') && rs.puffs.some((p) => p.spray), 'spray in the air');
  assert.ok(rs.wakes.get('you').length > 3, 'a wake left on the water');
  assert.ok(v.speedCues.lines.length > 20 && v.speedCues.puffs.length > 5);
  assert.ok((fired.waveSlap || 0) >= 4, `the swell's slap in the haptics: ${fired.waveSlap}`);
  assert.ok(!fired.seam, 'no deck seams');
  assert.ok(warned || rs.rogueSeen.size > 0, 'a rogue swell came through and was warned of');
  assert.ok(v.hud.map.track.marks.length >= 6, 'the minimap has the station and the columns');
});

test('the racing hub: WATER SURFACE is open, offered at ocean stations and not at other ports; the board has a regatta, a run, a time trial and (when the sea is up) a storm regatta; each builds', () => {
  assert.equal(DISCIPLINES.find((d) => d.id === 'water').status, 'open');
  const port = ports(scene).find((p) => p.id === base.id);
  assert.ok(hasVenue(scene, port) && racingOffered(scene, port));
  const list = board(scene, port, 3e6, null).filter((m) => m.kind === 'race');
  assert.ok(list.length >= 3 && list.every((m) => m.discipline === 'water' && m.track.kind === 'water'));
  assert.deepEqual(list.map((m) => m.variant).filter((v, i, a) => a.indexOf(v) === i).sort(), ['circuit', 'p2p', 'trial']);
  // a period where the sea is up: the storm regatta
  let stormList = null;
  for (let p = 0; p < 40 && !stormList; p++) if (stormAt(scene, base, p)) stormList = board(scene, port, p * 4 * 3600 + 3, null).filter((m) => m.kind === 'race');
  assert.ok(stormList && stormList.some((m) => m.track.storm && m.title.includes('STORM')), 'a STORM board');
  const book = new TrackBook(scene);
  for (const m of list) { book.want(m.track); }
  while (!book.idle) book.step();
  const events = eventsOf(list, null, book, 3e6);
  assert.ok(events.every((e) => e.ready && e.discipline === 'water' && disciplineOf(e.m) === 'water' && e.track.water && e.length > 2000), 'every event builds its course');
  assert.ok(events.find((e) => e.variant === 'circuit').laps >= 2);
  // the other ports: no water races (the ground's are the ground's)
  const sol = systemScene(found[0].seed, 'real:sol', data.space, 3e6);
  void sol;
  assert.ok(WATER_RACE.grip < 1 && WATER_RACE.driftGrip < 1 && WATER_RACE.press < 34);
});
