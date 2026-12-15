// The race (src/flight/race.js): the grid and its countdown, gates taken in order, a missed gate, laps, the finish, who is ahead, the rivals
// following the line with their skill and a mild rubber band, a respawn at the last gate after a crash, the splits to the best time, prizes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { circuitTrack, p2pTrack, relayFor, siteOfBase } from '../src/flight/racetrack.js';
import { newRace, stepRace, rivalInput, respawn, nextGate, lapOf, gateOf, progress, splitTo, bestOf, recordBest, prizeFor, prizesFor, feeFor, fmtTime, fmtSplit, RACE } from '../src/flight/race.js';
import { SPEEDER } from '../src/flight/speeder.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], site = siteOfBase(base);
const track = circuitTrack(body, site, 'logic');
const NONE = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
/** Run a race with the player driven by the rivals' own driver; returns the race when it is done (or the time limit). */
function drive(race, limit = 600) {
  while (race.phase !== 'done' && race.t < limit) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60));
  return race;
}

test('the grid: everyone is on the ground behind the start gate, still, until the lights go out; GO comes once', () => {
  const race = newRace(track, { seed: 1, env: { g: body.g } });
  assert.ok(race.racers.length >= 4 && race.racers.length <= 6, `${race.racers.length} on the grid (you and 3 to 5)`);
  assert.equal(race.phase, 'grid');
  assert.ok(race.t < -3, 'the countdown is on');
  const slots = new Set(race.racers.map((r) => `${r.c.x.toFixed(1)},${r.c.y.toFixed(1)}`));
  assert.equal(slots.size, race.racers.length, 'each on a slot of its own');
  const events = [];
  for (let i = 0; i < 60 * 5; i++) {
    const e = stepRace(race, 1 / 60, { ...NONE, throttle: 1 });
    events.push(...e);
    if (race.phase === 'grid') assert.ok(race.player.c.speed < 0.5, 'held on the grid under full throttle');
  }
  assert.equal(events.filter((e) => e.type === 'go').length, 1);
  assert.deepEqual(events.filter((e) => e.type === 'count').map((e) => e.n), [4, 3, 2, 1]);
  assert.equal(race.phase, 'run');
  assert.ok(race.player.c.speed > 20, 'away');
  assert.equal(RACE.rivals[0], 3); assert.equal(RACE.rivals[1], 5);
});

test('gates are taken in order, each once through its plane within the gate; the player is told which is next, and the lap', () => {
  const race = newRace(track, { seed: 2, practice: true, env: { g: body.g } });
  assert.equal(race.racers.length, 1, 'a time trial has the track to itself');
  assert.equal(nextGate(race, race.player).k, 0);
  assert.deepEqual(gateOf(race, race.player), { k: 0, of: track.gates.length });
  assert.deepEqual(lapOf(race, race.player), { lap: 1, laps: track.laps });
  race.t = 0; race.phase = 'run';
  // (placed by hand just short of gate 0, and moved through it)
  const g = track.gates[0], c = race.player.c;
  c.x = g.x - Math.cos(g.hd) * 3; c.y = g.y - Math.sin(g.hd) * 3; c.psi = g.hd; c.vx = Math.cos(g.hd) * 100; c.vy = Math.sin(g.hd) * 100;
  const ev = stepRace(race, 1 / 30, { ...NONE, throttle: 1 });
  assert.ok(ev.some((e) => e.type === 'gate' && e.k === 0), 'gate 0');
  assert.equal(race.player.gatesDone, 1);
  assert.equal(nextGate(race, race.player).k, 1);
  // gate 2 out of turn does nothing
  const g2 = track.gates[2];
  c.x = g2.x - Math.cos(g2.hd) * 3; c.y = g2.y - Math.sin(g2.hd) * 3; c.psi = g2.hd; c.vx = Math.cos(g2.hd) * 100; c.vy = Math.sin(g2.hd) * 100;
  stepRace(race, 1 / 30, { ...NONE, throttle: 1 });
  assert.equal(race.player.gatesDone, 1);
  // a pass wide of the next gate is a miss, not a gate
  const g1 = track.gates[1], nx = -Math.sin(g1.hd), ny = Math.cos(g1.hd);
  c.x = g1.x + nx * 60 - Math.cos(g1.hd) * 3; c.y = g1.y + ny * 60 - Math.sin(g1.hd) * 3; c.psi = g1.hd; c.vx = Math.cos(g1.hd) * 100; c.vy = Math.sin(g1.hd) * 100;
  const miss = stepRace(race, 1 / 30, { ...NONE, throttle: 1 });
  assert.ok(miss.some((e) => e.type === 'missed'));
  assert.equal(race.player.gatesDone, 1);
});

test('a whole race by the rivals\' driver: every lap and gate taken, the laps counted, the finish after the last, the field finishes, ranked by time', () => {
  const race = newRace(track, { seed: 3, rivals: 4, env: { g: body.g } });
  const events = [];
  while (race.phase !== 'done' && race.t < 600) events.push(...stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60)));
  assert.equal(race.phase, 'done', `done at ${race.t.toFixed(0)} s`);
  const laps = events.filter((e) => e.type === 'lap');
  assert.equal(laps.length, track.laps, 'a lap each time round');
  assert.ok(laps.every((l) => l.time > 30 && l.time < 150), `lap times ${laps.map((l) => l.time.toFixed(0))}`);
  assert.equal(events.filter((e) => e.type === 'gate').length, race.total, 'every gate, the start gate again at the end');
  const fin = events.find((e) => e.type === 'finish');
  assert.ok(fin && fin.time > 60);
  assert.equal(race.player.finished, fin.time);
  assert.equal(race.player.gatesDone, track.gates.length * track.laps + 1);
  const done = race.racers.filter((r) => r.finished != null).sort((a, b) => a.finished - b.finished);
  done.forEach((r, i) => assert.equal(r.place, i + 1, 'the place follows the time'));
  assert.ok(done.length >= 2, 'the best of the field home'); // (the expert driver wins by seconds and the race is shown 7 s after it finishes: the best rival is in, the others are counted by where they were)
  // the rivals have skill of their own, a mild spread
  const sk = race.racers.filter((r) => !r.player).map((r) => r.skill);
  assert.ok(Math.max(...sk) - Math.min(...sk) > 0.01 && Math.min(...sk) > 0 && Math.max(...sk) < 1.1); // (skills are on the driver's 0..1 scale now (src/flight/driver.js), a spread field, none above the best tier's 1.1)
  assert.ok(race.result.place >= 1 && race.result.place <= race.racers.length);
});

test('a point to point run has one lap and finishes at its last gate', () => {
  const relay = relayFor(body, site, 'logic');
  const t = p2pTrack(body, site, { name: 'Relay', x: relay.x, y: relay.y }, 'logic');
  const race = newRace(t, { seed: 4, practice: true, env: { g: body.g } });
  assert.equal(race.total, t.gates.length);
  drive(race, 900);
  assert.equal(race.phase, 'done');
  assert.equal(race.player.gatesDone, t.gates.length);
  assert.ok(race.player.finished > 100);
});

test('who is ahead: by gates taken and how far on to the next; a finished racer is ahead of everyone', () => {
  const race = newRace(track, { seed: 5, rivals: 2, env: { g: body.g } });
  race.t = 0; race.phase = 'run';
  const [a, b] = [race.racers[1], race.racers[2]];
  a.gatesDone = 4; b.gatesDone = 3;
  assert.ok(progress(race, a) > progress(race, b));
  b.gatesDone = 4; const g = nextGate(race, a);
  a.c.x = g.x - 400; a.c.y = g.y; b.c.x = g.x - 80; b.c.y = g.y;
  assert.ok(progress(race, b) > progress(race, a), 'nearer the next gate');
  race.player.finished = 90;
  stepRace(race, 1 / 60, NONE);
  assert.equal(race.player.place, 1);
});

test('a crash takes you back to the last gate you took, still, with some hull; the rivals can be stuck and are put back too', () => {
  const race = newRace(track, { seed: 6, practice: true, env: { g: body.g } });
  race.t = 0; race.phase = 'run';
  const g = track.gates[0], c = race.player.c;
  c.x = g.x - 2; c.y = g.y; c.psi = g.hd; c.vx = 100 * Math.cos(g.hd); c.vy = 100 * Math.sin(g.hd);
  stepRace(race, 1 / 30, { ...NONE, throttle: 1 });
  assert.equal(race.player.last.k, 0);
  // far from it, crashed
  c.x += 500; c.hull = 0.2; c.crash = 0.05; c.crashed = true;
  const ev = stepRace(race, 0.1, NONE);
  assert.ok(ev.some((e) => e.type === 'respawn'));
  assert.ok(Math.hypot(c.x - g.x, c.y - g.y) < 1, 'at the gate');
  assert.ok(c.speed < 1 && c.hull >= 0.45);
  assert.equal(race.player.respawns, 1);
  respawn(race, race.player);
  assert.equal(race.player.respawns, 2);
});

test('the rubber band is mild: a rival well ahead of you eases a few percent, well behind it presses a few; never more than 6%', () => {
  assert.ok(RACE.band.behind <= 0.06 && RACE.band.ahead <= 0.06);
  assert.ok(RACE.band.start >= 200, 'it only starts at a real gap');
});

test('the split to the best time at each gate, and the best times kept per track (a better total replaces; a lap record is its own)', () => {
  const profile = {};
  const race = newRace(track, { seed: 8, practice: true, env: { g: body.g } });
  drive(race);
  assert.equal(bestOf(profile, track.id), null);
  const first = recordBest(profile, race);
  assert.ok(first.record && first.lapRecord);
  const kept = bestOf(profile, track.id);
  assert.equal(kept.total, race.player.finished);
  assert.equal(kept.splits.length, race.total);
  // a slower run: no record, and the splits are +
  const slow = newRace(track, { seed: 9, practice: true, env: { g: body.g } });
  slow.player.splits = kept.splits.map((s) => s + 0.5); slow.player.finished = kept.total + 3; slow.player.bestLap = kept.lap + 2;
  assert.ok(Math.abs(splitTo(kept, slow.player) - 0.5) < 1e-9);
  const again = recordBest(profile, slow);
  assert.ok(!again.record && !again.lapRecord);
  assert.equal(bestOf(profile, track.id).total, kept.total);
  // a faster one replaces
  const fast = newRace(track, { seed: 10, practice: true, env: { g: body.g } });
  fast.player.splits = kept.splits.map((s) => s - 1); fast.player.finished = kept.total - 4; fast.player.bestLap = kept.lap - 1;
  assert.ok(recordBest(profile, fast).record);
  assert.equal(bestOf(profile, track.id).total, kept.total - 4);
  assert.equal(splitTo(null, race.player), null);
  assert.equal(fmtTime(75.5), '1:15.50'); assert.equal(fmtSplit(0.42), '+0.42'); assert.equal(fmtSplit(-1.3), '-1.30'); assert.equal(fmtTime(null), '-:--.--');
});

test('the purse: first, second and third are paid in proportion to the entry, nothing below, nothing for a time trial', () => {
  const fee = feeFor(track);
  assert.ok(fee >= 200 && fee <= 600, `${fee}`);
  const [p1, p2, p3] = prizesFor(fee);
  assert.ok(p1 > p2 && p2 > p3 && p3 > fee, 'even third is more than the entry');
  assert.equal(prizeFor(1, fee), p1); assert.equal(prizeFor(2, fee), p2); assert.equal(prizeFor(3, fee), p3);
  assert.equal(prizeFor(4, fee), 0); assert.equal(prizeFor(1, fee, true), 0);
  assert.ok(SPEEDER.top > 0);
});
