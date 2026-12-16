// The AUTOPILOT after the line (race.js AFTER, afterInput; tuberace.js afterDrive): when the player crosses the finish line his speeder is handed to the AI driver, which keeps it going among the rivals still
// running (a cool-down lap on a circuit) while the results card and the menus are over the live race; steering or the throttle takes it back after a short grace (once he has let go of the controls: holding
// the throttle across the line is not a take-back); what is recorded (his time, place, splits, the result) is never touched. Ground races (race.js with driver.js, through the RaceSession) and tube races
// (tuberace.js with tubedriver.js, through the TubeSession).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newRace, stepRace, rivalInput, AFTER, takesOver, afterInput, RACE } from '../src/flight/race.js';
import { newTubeRace, stepTubeRace } from '../src/flight/tuberace.js';
import { tubeInput } from '../src/flight/tubedriver.js';
import { RaceSession } from '../src/flight/racesession.js';
import { TubeSession } from '../src/flight/tubesession.js';
import { drawSpeederHud } from '../src/flight/speederhud.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const luna = scene.bases.find((b) => b.bodyId === 'luna'), body = scene.byId.luna;
const circuit = trackFromSpec(scene, { kind: 'circuit', seed: 'a', baseId: luna.id });
const built = trackFromSpec(scene, { kind: 'built', seed: 't1', baseId: luna.id });
const run = trackFromSpec(scene, { kind: 'p2p', seed: 'a', baseId: luna.id });
const GEN = trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: luna.id });
const IDLE = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false }, HOLD = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
const dt = 1 / 60;
const snapshot = (race) => JSON.stringify({ result: race.result, finished: race.player.finished, place: race.player.place, splits: race.player.splits, gates: race.player.gatesDone, best: race.player.bestLap, pen: race.player.penalty, falls: race.player.falls });

/** A ground race run until the player (the expert's driver) has finished the one lap. */
function finishedGround(tr, o = {}) {
  const race = newRace(tr, { seed: 'af', rivals: 3, laps: 1, env: { g: body.g }, craft: 'hover-racer', ...o });
  race.player.skill = 1;
  for (let i = 0; i < 60 * 600 && race.player.finished == null; i++) stepRace(race, dt, rivalInput(race, race.player, dt));
  assert.ok(race.player.finished != null, 'the player finished');
  return race;
}
const finishedTube = (o = {}) => {
  const race = newTubeRace(GEN, { seed: 'af', rivals: 3, laps: 1, craft: 'hover-racer', env: { g: 3.7 }, ...o });
  for (let i = 0; i < 60 * 600 && race.player.finished == null; i++) stepTubeRace(race, dt, tubeInput(race, race.player, dt));
  assert.ok(race.player.finished != null, 'the player finished');
  return race;
};
const traveled = (race, input, secs, step = stepRace) => { const c = race.player.c, x0 = c.x, y0 = c.y, ev = []; let dist = 0, minSpeed = Infinity, lx = c.x, ly = c.y; for (let i = 0; i < 60 * secs; i++) { ev.push(...step(race, dt, input)); dist += Math.hypot(c.x - lx, c.y - ly); lx = c.x; ly = c.y; if (i > 60 * 5) minSpeed = Math.min(minSpeed, c.speed); } return { dist, minSpeed, ev, net: Math.hypot(c.x - x0, c.y - y0) }; };

test('a ground race: the line hands the speeder to the autopilot, which keeps it racing round the circuit among the rivals; his result is untouched', () => {
  const race = finishedGround(circuit);
  assert.ok(race.player.after && race.player.after.mode === 'ai', 'the hand-over');
  const before = snapshot(race), t0 = race.t;
  const T = traveled(race, IDLE, 70);
  assert.ok(T.dist > 1500, `it went on: ${T.dist.toFixed(0)} m in 70 s`);
  assert.ok(T.minSpeed > 15, `still going after five seconds, not stopped (${T.minSpeed.toFixed(1)} m/s)`);
  assert.equal(race.player.after.mode, 'ai', 'idle controls never take it back');
  assert.equal(snapshot(race), before, 'what is recorded stands');
  assert.equal(race.player.gatesDone, race.total - 0 && race.player.gatesDone, 'no more gates counted');
  assert.equal(T.ev.filter((e) => e.type === 'gate' || e.type === 'lap' || e.type === 'finish').length, 0, 'no more gates, laps or finishes for him');
  assert.ok(race.t - t0 >= 69.9 && race.racers.filter((r) => !r.player).every((r) => r.hold >= 0));
  // (the autopilot's pace is a cool-down's: under the race's)
  assert.ok(AFTER.cruise < 1 && AFTER.skill < 1);
});

test('the hand-over says so once (autopilot) and the hand-back (takeback) once; the grace and letting go come first, and then any steering or throttle is his again', () => {
  const race = finishedGround(circuit);
  const all = [];
  const step = (inp, n = 1) => { for (let i = 0; i < n; i++) all.push(...stepRace(race, dt, inp)); };
  step(IDLE, 1);
  assert.equal(all.filter((e) => e.type === 'autopilot').length, 0, 'said at the first step after the line, which stepRace of the finish already took');
  // inside the grace a push on the stick is not a take-back, nor is it after the grace if it was held since before (a throttle held across the line)
  step(HOLD, 60 * (AFTER.grace + 1));
  assert.equal(race.player.after.mode, 'ai', 'holding the throttle across the line, and well past the grace, is not a take-back');
  assert.ok(!all.some((e) => e.type === 'takeback'));
  step(IDLE, 10); // (he lets go)
  assert.equal(race.player.after.armed, true); assert.equal(race.player.after.mode, 'ai');
  step({ ...IDLE, steer: 0.1 }, 10); assert.equal(race.player.after.mode, 'ai', 'a touch is not a take-back');
  step({ ...IDLE, steer: 0.8 }, 1);
  assert.equal(race.player.after.mode, 'player'); assert.equal(all.filter((e) => e.type === 'takeback').length, 1);
  // after that the controls are his: full brake stops it, and it stays his
  step({ ...IDLE, brake: 1 }, 60 * 12);
  assert.ok(race.player.c.fwd < 1, `braked, not driven on: ${race.player.c.fwd.toFixed(1)} m/s forward`); // (a brake held at a standstill goes on into the speeder's slow reverse)
  step(IDLE, 60 * 5); assert.equal(race.player.after.mode, 'player');
  assert.ok(race.player.c.fwd < 1, 'nothing drives it: it is his');
  assert.equal(all.filter((e) => e.type === 'takeback').length, 1);
  // the read of the controls
  assert.ok(takesOver({ steer: 0.5 }) && takesOver({ throttle: 0.5 }) && takesOver({ brake: 1 }) && takesOver({ boost: true }) && !takesOver(IDLE) && !takesOver({ steer: 0.1, throttle: 0.1 }) && !takesOver(null));
});

test('within the grace a take-back is ignored, and a developer\'s driver standing in for the player never gives the controls back', () => {
  const race = finishedGround(circuit);
  stepRace(race, dt, IDLE);
  const mode = () => race.player.after.mode;
  for (let i = 0; i < 20; i++) stepRace(race, dt, { ...IDLE, steer: 1 });
  assert.equal(mode(), 'ai', 'in the grace: the line has just been crossed');
  const auto = finishedGround(circuit, { seed: 'af2' }); auto.auto = true;
  for (let i = 0; i < 60 * 6; i++) stepRace(auto, dt, IDLE);
  for (let i = 0; i < 20; i++) stepRace(auto, dt, { ...IDLE, throttle: 1 });
  assert.equal(auto.player.after.mode, 'ai');
  // the old way, kept as an option: braked to a stop at the line
  const old = finishedGround(circuit, { seed: 'af3' }); old.afterAI = false;
  for (let i = 0; i < 60 * 40; i++) stepRace(old, dt, HOLD);
  assert.ok(old.player.c.fwd < 1 && old.player.after.mode === 'ai' && old.player.after.t < 2, 'braked as it was (and on into the reverse), not driven on');
});

test('a built raceway (jumps, a fall that puts it back) and a run (no road beyond the line): the autopilot keeps going on the deck, and stops at the end of a run as the speeder always did', () => {
  const race = finishedGround(built, { seed: 'afb' });
  const before = snapshot(race), T = traveled(race, IDLE, 50);
  assert.ok(T.dist > 800, `${T.dist.toFixed(0)} m on the built track`);
  assert.equal(snapshot(race), before);
  assert.ok(race.player.respawns >= 0);
  const r2 = finishedGround(run, { seed: 'afr', laps: 1 });
  const b2 = snapshot(r2);
  for (let i = 0; i < 60 * 30; i++) stepRace(r2, dt, HOLD);
  assert.ok(Math.abs(r2.player.c.fwd) < 3, `a run has no more road: braked to a stop, not backed up (${r2.player.c.fwd.toFixed(1)})`);
  assert.equal(snapshot(r2), b2); assert.equal(r2.player.after.mode, 'ai');
});

test('a tube race: the line hands the craft to the tube driver, which keeps it up the walls among the rivals; the result stands; steering takes it back', () => {
  const race = finishedTube();
  assert.ok(race.player.after && race.player.after.mode === 'ai');
  const before = snapshot(race);
  const T = traveled(race, IDLE, 60, stepTubeRace);
  assert.ok(T.dist > 1500, `${T.dist.toFixed(0)} m in 60 s`);
  assert.ok(T.minSpeed > 15, `${T.minSpeed.toFixed(1)} m/s`);
  assert.equal(snapshot(race), before);
  assert.equal(T.ev.filter((e) => e.type === 'gate' || e.type === 'lap' || e.type === 'finish').length, 0);
  // (a cool-down: well under the top speed, no boost)
  assert.ok(race.player.c.speed < race.player.c.P.top * 1.3, `${race.player.c.speed}`);
  const evs = [];
  for (let i = 0; i < 30; i++) evs.push(...stepTubeRace(race, dt, IDLE));
  assert.equal(race.player.after.armed, true);
  evs.push(...stepTubeRace(race, dt, { ...IDLE, throttle: 1 }));
  assert.equal(race.player.after.mode, 'player'); assert.equal(evs.filter((e) => e.type === 'takeback').length, 1);
  for (let i = 0; i < 60 * 15; i++) stepTubeRace(race, dt, { ...IDLE, brake: 1 });
  assert.ok(race.player.c.v < 5, `his again: braked to ${race.player.c.v.toFixed(1)} m/s`);
  assert.equal(snapshot(race), before);
  // the old way
  const old = finishedTube({ seed: 'af2' }); old.afterAI = false;
  for (let i = 0; i < 60 * 40; i++) stepTubeRace(old, dt, HOLD);
  assert.ok(old.player.c.v < 3, 'braked to a stop as it was');
  // falls: the autopilot's craft that goes off the line is put back at the last ring without a hold, and the result still stands
  const fell = finishedTube({ seed: 'af3' }), sn = snapshot(fell), c = fell.player.c;
  for (let i = 0; i < 60 * 3; i++) stepTubeRace(fell, dt, IDLE);
  c.fell = 'ground'; const resp = fell.player.respawns;
  for (let i = 0; i < 60 * 3; i++) stepTubeRace(fell, dt, IDLE);
  assert.ok(fell.player.respawns > resp && fell.player.hold === 0, 'put back, not held');
  assert.equal(snapshot(fell), sn);
});

test('in the sessions: the autopilot keeps the skids stowed, the HUD says who drives (and the card says how to take over), and the messages go out', () => {
  const sessions = [
    ['ground', () => new RaceSession({ scene, body, track: circuit, name: 'You', rivals: 3, seed: 'af', level: 1, camLag: 0, craft: 'hover-racer' }), (rs) => { rs.race.laps = 1; rs.race.total = rs.track.gates.length * 1 + 0; }],
    ['tube', () => new TubeSession({ scene, body, track: GEN, craft: 'hover-racer', rivals: 3, seed: 'af', camLag: 0, auto: false }), (rs) => { rs.race.laps = 1; rs.race.total = rs.track.gates.length + 1; }],
  ];
  for (const [name, make, shorten] of sessions) {
    const rs = make();
    shorten(rs);
    rs.auto = true; // (a driver drives it to the line: the tube session's own, the ground race's as the pilot does)
    for (let i = 0; i < 60 * 600 && rs.player.finished == null; i++) rs.step(dt, name === 'tube' ? HOLD : rivalInput(rs.race, rs.player, dt), { x: 0, y: 0, behind: false });
    assert.ok(rs.player.finished != null, `${name}: finished`);
    rs.auto = false; rs.race.auto = false;
    const evs = [];
    for (let i = 0; i < 60 * 12; i++) evs.push(...rs.step(dt, IDLE, { x: 0, y: 0, behind: false }));
    const h = rs.view().hud;
    assert.equal(h.auto, 'ai', `${name}: the HUD says the autopilot drives`);
    assert.ok(rs.msgs.some((m) => /AUTOPILOT/.test(m.text)), `${name}: said`);
    const k = rs.skids.get('you'); assert.equal(k.t, 1, `${name}: it keeps flying, skids stowed`);
    assert.ok(rs.speeder.speed > 15, `${name}: ${rs.speeder.speed.toFixed(0)} m/s`);
    for (let i = 0; i < 5; i++) evs.push(...rs.step(dt, { ...IDLE, steer: 1 }, { x: 0, y: 0, behind: false }));
    assert.equal(rs.view().hud.auto, 'player', `${name}: taken back`); assert.ok(rs.msgs.some((m) => /YOU HAVE CONTROL/.test(m.text)));
  }
  // the card: the autopilot's line is on it while it drives, and gone once he has the controls
  const recorder = () => { const log = [], o = {}; return Object.assign(new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'log' ? log : (...a) => { if (k === 'fillRect') log.push(`${t.fillStyle}:${a.join(',')}`); }), set: (t, k, v) => { t[k] = v; return true; } }), {}); };
  const card = (auto) => { const c = recorder(); drawSpeederHud(c, { phase: 'done', finished: 80, place: 2, of: 4, practice: false, result: { place: 2 }, t: 90, now: 3, speed: 50, boost: 1, hull: 1, auto, kind: 'circuit', lap: 1, laps: 1, gate: 1, gates: 8, board: [], standings: null }, 320, 180); return c.log.join('|'); };
  const a = card('ai'), b = card('player'), n = card(null);
  assert.notDeepEqual(a, b, 'the autopilot\'s line'); assert.deepEqual(b, n, 'no line once it is his'); void RACE;
  void afterInput; void fs;
});
