// The race mission's flow (src/flight/racemission.js, missions.js): the entry on a settlement's board, entering (the fee paid), racing, the
// result (the place, the purse paid at once, the standing, the best time kept), pulling out, and an entry left over by a game that closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports, check, nextStep } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newRace, stepRace, rivalInput, prizesFor } from '../src/flight/race.js';
import { enterRace, finishRace, abandonRace, refundStale, whyNot } from '../src/flight/racemission.js';
import { RaceSession } from '../src/flight/racesession.js';
import { loadProfile } from '../src/flight/career.js';
import { setRacesOpen } from '../src/flight/racecareer.js'; setRacesOpen(false); // (changed: races are open with no fee by default for testing; these tests check the license and fee rules)

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId];
const profile0 = () => ({ ...loadProfile({ getItem: () => null, setItem() {} }), credits: 5000, missions: [] });
const port = ports(scene).find((p) => p.id === base.id);
const offer = (variant) => board(scene, port, sys.startMt, null).find((m) => m.kind === 'race' && m.variant === variant);

test('a settlement\'s board has the races: a circuit, a run, the free time trial; they ride the same board as the other work', () => {
  const b = board(scene, port, sys.startMt, null);
  assert.ok(b.some((m) => m.kind === 'courier' || m.kind === 'survey' || m.kind === 'sample'), 'the usual work is there');
  const races = b.filter((m) => m.kind === 'race');
  assert.deepEqual(races.map((m) => m.variant).filter((v) => v !== 'built' && v !== 'tube'), ['circuit', 'p2p', 'trial']); // (a settlement may offer a built raceway besides: tests/built-track.test.mjs; and the free TUBE time trial: tests/tube-racing.test.mjs)
  assert.equal(new Set(b.map((m) => m.id)).size, b.length, 'unique ids');
  for (const m of races) { assert.equal(m.issuer.id, base.id); assert.ok(m.title && m.text && m.track && m.deadline > sys.startMt); }
  // a station has none
  const st = ports(scene).find((p) => p.kind === 'station');
  if (st) assert.ok(!board(scene, st, sys.startMt, null).some((m) => m.kind === 'race'));
  // the board changes by the hour, the tracks don't
  const later = board(scene, port, sys.startMt + 5 * 3600, null).filter((m) => m.kind === 'race');
  assert.deepEqual(later[0].track, races[0].track);
  assert.ok(nextStep(scene, races[0], () => [0, 0, 0]).port === base.id);
  assert.equal(check(scene, races[0], [], base.id, sys.startMt, {}), null, 'a race is run and paid by the flight, not checked');
});

test('entering: the fee is paid and the entry kept as racing; no credits, no entry; a time trial is free and kept nowhere', () => {
  const p = profile0(), m = offer('circuit');
  assert.equal(whyNot(p, m), null);
  const r = enterRace(p, m);
  assert.ok(r.ok && r.mission.stage === 'racing' && r.mission.paid === m.fee);
  assert.equal(p.credits, 5000 - m.fee);
  assert.equal(p.missions.length, 1);
  assert.match(whyNot(p, offer('p2p')), /already/, 'one race at a time');
  const poor = { ...profile0(), credits: m.fee - 1 };
  const no = enterRace(poor, m);
  assert.ok(!no.ok && /not enough/.test(no.why)); assert.equal(poor.missions.length, 0); assert.equal(poor.credits, m.fee - 1);
  const t = offer('trial'), free = profile0();
  const tr = enterRace(free, t);
  assert.ok(tr.ok && tr.mission === null); assert.equal(free.credits, 5000); assert.equal(free.missions.length, 0);
});

test('a race run through: the place is the result, first to third are paid at once, the entry comes off the books, the best time is kept', () => {
  const p = profile0(), m = offer('circuit'), entered = enterRace(p, m).mission, credits = p.credits;
  const track = trackFromSpec(scene, m.track), race = newRace(track, { seed: 11, rivals: 3, env: { g: body.g } });
  while (race.phase !== 'done' && race.t < 600) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60));
  assert.equal(race.phase, 'done');
  const res = finishRace(p, entered, race);
  assert.ok(res.place >= 1 && res.place <= 4);
  const prize = [...prizesFor(m.fee), 0][Math.min(3, res.place - 1)];
  assert.equal(res.prize, prize);
  assert.equal(p.credits, credits + prize);
  assert.equal(p.missions.length, 0, 'off the books');
  assert.ok(res.record, 'a first time on the track is a best');
  assert.equal(p.raceBest[track.id].total, race.player.finished);
  if (prize > 0) assert.equal(p.done, 1);
  assert.equal(race.result.prize, res.prize);
  // the same track again, a little slower: no record
  const again = newRace(track, { seed: 12, rivals: 3, env: { g: body.g } });
  while (again.phase !== 'done' && again.t < 600) stepRace(again, 1 / 60, { ...rivalInput(again, again.player, 1 / 60), throttle: 0.9 });
  const r2 = finishRace(p, null, again);
  assert.ok(!r2.record || again.player.finished < race.player.finished);
});

test('a win pays the first prize, and the venue\'s faction thinks the better of you; a time trial pays nothing and moves nothing', () => {
  const p = profile0(), m = offer('circuit');
  const entered = enterRace(p, m).mission;
  const track = trackFromSpec(scene, m.track), race = newRace(track, { seed: 13, rivals: 0, env: { g: body.g } });
  race.practice = false;
  while (race.phase !== 'done' && race.t < 600) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60));
  assert.equal(race.player.place, 1, 'alone on the track');
  const before = p.credits, stand = p.standing[m.issuer.faction] || 0;
  const res = finishRace(p, entered, race);
  assert.equal(res.prize, m.prizes[0]);
  assert.equal(p.credits, before + m.prizes[0]);
  assert.ok((p.standing[m.issuer.faction] || 0) > stand);
  const t = offer('trial'), q = profile0(), c = q.credits;
  const tr = newRace(track, { seed: 14, practice: true, env: { g: body.g } });
  while (tr.phase !== 'done' && tr.t < 600) stepRace(tr, 1 / 60, rivalInput(tr, tr.player, 1 / 60));
  const rt = finishRace(q, null, tr);
  assert.equal(rt.prize, 0); assert.equal(q.credits, c); assert.ok(rt.record);
  void t;
});

test('pulling out forfeits the fee; a race left on the books by a game that closed is refunded, the money not counted as earned', () => {
  const p = profile0(), m = offer('p2p'), entered = enterRace(p, m).mission;
  assert.equal(abandonRace(p, entered).forfeit, m.fee);
  assert.equal(p.missions.length, 0); assert.equal(p.credits, 5000 - m.fee);
  const q = profile0(), e2 = enterRace(q, m).mission; void e2;
  const earned = q.earned;
  assert.equal(refundStale(q), m.fee);
  assert.equal(q.credits, 5000); assert.equal(q.missions.length, 0); assert.equal(q.earned, earned);
  assert.equal(refundStale(q), 0);
});

test('the session: a race on the real scene, stepped and viewed: camera, models, rocks, lights, cues and the HUD numbers all come out sound', () => {
  const m = offer('circuit'), track = trackFromSpec(scene, m.track);
  const rs = new RaceSession({ lead: 0, scene, body, track, name: 'You', rivals: 3, seed: 'v', level: 1, camLag: 1 }); // (lead: 0: no parked grid before the count: tests/board-long.test.mjs)
  const first = rs.view();
  assert.ok(first.models.some((x) => x.mesh === 'speeder') && first.models.some((x) => x.mesh === 'gate') && first.models.some((x) => x.mesh === 'pylon'));
  assert.equal(first.hud.phase, 'grid'); assert.ok(first.hud.count >= 3);
  let v, sawGo = false;
  const drive = () => rivalInput(rs.race, rs.race.player, 1 / 60); // (the rivals' driver at the stick: the circuit bends)
  for (let i = 0; i < 60 * 14; i++) { const ev = rs.step(1 / 60, drive()); if (ev.some((e) => e.type === 'go')) sawGo = true; v = rs.view(); }
  assert.ok(sawGo);
  const s = rs.speeder;
  assert.ok(s.speed > 60, `${s.speed}`);
  for (const x of [...v.cam.p, ...v.cam.f, ...v.cam.r, ...v.cam.u, v.fov]) assert.ok(Number.isFinite(x));
  assert.ok(Math.abs(Math.hypot(...v.cam.f) - 1) < 1e-6 && Math.abs(Math.hypot(...v.cam.r) - 1) < 1e-6);
  assert.ok(Math.abs(v.cam.f[0] * v.cam.r[0] + v.cam.f[1] * v.cam.r[1] + v.cam.f[2] * v.cam.r[2]) < 1e-6, 'an orthonormal camera');
  assert.ok(v.fov > 1.25 * 0.95 && v.fov < 1.9, `${v.fov} rad`);
  assert.ok(v.speedCues.lines.length > 20, `${v.speedCues.lines.length} lines`);
  assert.ok(v.speedCues.puffs.length > 5, 'dust behind');
  assert.ok(v.lamps.length >= 2 && v.models.length > 30);
  assert.ok(v.hud.speed > 60 && v.hud.gateBearing != null && v.hud.board.length === 4);
  assert.ok(v.post.blur > 0 && v.post.caK > 1);
  // the views go round; the hood hides your own speeder
  assert.deepEqual([rs.cycleView(), rs.cycleView(), rs.cycleView()], ['close', 'hood', 'chase']);
  rs.cycleView(); rs.cycleView();
  assert.ok(!rs.view().models.some((x) => x.id === 'race:you'));
  // the sound's events: pylons passed close, gates
  let pass = 0; rs.viewName = 'chase';
  for (let i = 0; i < 60 * 4; i++) { if (rs.step(1 / 60, drive()).some((e) => e.type === 'pass')) pass++; }
  assert.ok(pass > 3, `${pass} whooshes in 4 s`);
});
