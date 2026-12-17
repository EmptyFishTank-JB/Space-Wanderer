// The race's rumble (src/flight/racehaptics.js) on a simulated session (a RaceSession flown by the race's own driver, the Gamepad API mocked under the real
// mixer): the lights, a gate, the boost's kick and rumble, a landing, a knock and a crash fire what they should; the air is silent; the SPEED EFFECTS level
// scales it; the deck's joints come faster as it goes faster; a rival passing is a faint cue on its side; the race stopped, everything stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';
import { rivalInput } from '../src/flight/race.js';
import { SPEED_LEVELS } from '../src/flight/speedfx.js';
import { createRaceHaptics, RACE_HAPTICS } from '../src/flight/racehaptics.js';
import { createHaptics, EFFECTS } from '../src/ui/haptics.js';
import { createGamepadRumble } from '../src/platform.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId];
const T = trackFromSpec(scene, { kind: 'built', seed: 't1', baseId: base.id });
const session = (o = {}) => new RaceSession({ lead: 0, scene, body, track: T, name: 'You', rivals: 3, seed: 'v', craft: 'hover-racer', level: 1, ...o }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)

/** A recording mixer: what the hooks ask for, without the pad. */
const spy = () => {
  const s = { layers: {}, fired: [], stops: 0, layer(id, x) { s.layers[id] = x; }, fire(id, k) { s.fired.push([id, k]); return true; }, stopAll() { s.stops++; }, ids: () => s.fired.map((f) => f[0]) };
  return s;
};
/** Fly the player with the race's driver until `until(ev)` says stop (or `secs` pass), the hooks fed each frame. */
function fly(rs, rh, { secs = 60, boost = false, until = () => false, dt = 1 / 60 } = {}) {
  const all = [];
  for (let t = 0; t < secs; t += dt) {
    const inp = rs.race.t < 0 ? { steer: 0, throttle: 0, brake: 0, boost: false, drift: false } : { ...rivalInput(rs.race, rs.race.player, dt), boost };
    const ev = rs.step(dt, inp);
    rh.step(rs, dt, ev, inp);
    all.push(...ev);
    if (until(ev, rs)) break;
  }
  return all;
}

test('the lights and the start: the four counts are ticks that grow, GO is bigger; the engine hums once it is going', () => {
  const rs = session(), h = spy(), rh = createRaceHaptics(h);
  fly(rs, rh, { until: (ev) => ev.some((e) => e.type === 'go') });
  const ids = h.ids();
  assert.equal(ids.filter((i) => i === 'countTick').length, 4, 'the race counts 4, 3, 2, 1');
  assert.equal(ids.at(-1) === 'go' || ids.includes('go'), true);
  const ticks = h.fired.filter((f) => f[0] === 'countTick').map((f) => f[1]);
  assert.ok(ticks[0] < ticks[1] && ticks[1] < ticks[2] && ticks[2] < ticks[3], `${ticks}`);
  assert.ok(h.fired.find((f) => f[0] === 'go')[1] > 0 && ticks[3] <= 1);
  fly(rs, rh, { secs: 4 });
  assert.ok(h.layers.racerEngine > 0.2, `the engine: ${h.layers.racerEngine}`);
  assert.ok(h.layers.speedBuzz > 0 && h.layers.speedBuzz <= 1);
});

test('a gate is a tick, harder at speed; a lap a double one', () => {
  const rs = session(), h = spy(), rh = createRaceHaptics(h);
  const evs = fly(rs, rh, { secs: 90, until: (ev) => ev.some((e) => e.type === 'gate') });
  const g = evs.find((e) => e.type === 'gate');
  assert.ok(g, 'a gate passed');
  const tick = h.fired.find((f) => f[0] === 'gateTick');
  assert.ok(tick && tick[1] > 0.5 && tick[1] <= 1.1, JSON.stringify(tick));
  const slow = spy(), rs2 = session(), rh2 = createRaceHaptics(slow);
  rh2.step(rs2, 0.016, [{ type: 'gate', k: 0, n: 1, speed: 10 }], {}); rh2.step(rs2, 0.016, [{ type: 'gate', k: 1, n: 2, speed: 140 }], {});
  const [a, b] = slow.fired.filter((f) => f[0] === 'gateTick').map((f) => f[1]);
  assert.ok(a < b, 'a gate taken at speed is harder');
  rh2.step(rs2, 0.016, [{ type: 'lap', lap: 1, time: 50 }], {});
  assert.ok(slow.ids().includes('lap'));
});

test('the boost: a kick as it lights (once), a sustained rumble while it burns, easing off after', () => {
  const rs = session(), h = spy(), rh = createRaceHaptics(h);
  fly(rs, rh, { secs: 8, until: (ev, r) => r.race.phase === 'run' && r.race.t > 3 });
  const before = h.ids().filter((i) => i === 'boostKick').length;
  fly(rs, rh, { secs: 1.5, boost: true });
  assert.equal(h.ids().filter((i) => i === 'boostKick').length, before + 1, 'one kick for one boost');
  assert.ok(h.layers.boostRumble > 0.4, `the rumble: ${h.layers.boostRumble}`);
  fly(rs, rh, { secs: 6, boost: false });
  assert.ok(h.layers.boostRumble < 0.2, 'and it eases away when the boost ends');
});

test('a landing is a thump by how hard it came down; a hard knock a knock, a crash a crash; the air is silent', () => {
  const rs = session(), h = spy(), rh = createRaceHaptics(h);
  fly(rs, rh, { secs: 6, until: (ev, r) => r.race.t > 4 });
  const s = rs.speeder, run = (ev = []) => { rh.step(rs, 0.016, ev, {}); };
  run();
  // up in the air: the ground's layers go to nothing at once
  s.air = true; run();
  for (const id of ['racerEngine', 'speedBuzz', 'rough', 'drift', 'brake']) assert.equal(h.layers[id], 0, `${id} is silent in the air`);
  s.air = false;
  h.fired.length = 0;
  s.landing = { t: 123.4, vn: -22, air: 1.2, speed: 80 }; run();
  const soft = h.fired.find((f) => f[0] === 'landing');
  assert.ok(soft, 'the landing thumps');
  s.landing = { t: 124.4, vn: -8, air: 0.6, speed: 80 }; run();
  s.landing = { t: 125.4, vn: -2, air: 0.4, speed: 80 }; run();
  const thumps = h.fired.filter((f) => f[0] === 'landing').map((f) => f[1]);
  assert.equal(thumps.length, 2, 'a touch of 2 m/s is nothing');
  assert.ok(soft[1] > thumps[1], 'a harder landing is a harder thump');
  assert.ok(soft[1] > 0.3 && soft[1] <= 1.3);
  // knocks: scaled by the impact, a crash at the craft's crash speed
  h.fired.length = 0;
  run([{ type: 'knock', kind: 'rock', impact: 15 }, { type: 'knock', kind: 'rock', impact: 45 }]);
  const k = h.fired.filter((f) => f[0] === 'knock').map((f) => f[1]);
  assert.equal(k.length, 2); assert.ok(k[0] < k[1]);
  run([{ type: 'knock', kind: 'wall', impact: s.P.crashSpeed + 5 }]);
  assert.ok(h.ids().includes('crash'));
  // a hard landing that is a crash is the crash alone, not a thump on top of it
  h.fired.length = 0;
  s.landing = { t: 200, vn: -50, air: 1, speed: 100 };
  run([{ type: 'knock', kind: 'land', impact: 50 + s.P.crashSpeed }]);
  assert.deepEqual(h.ids().filter((i) => i === 'crash' || i === 'landing'), ['crash']);
  // down, and crashed: the ground's layers are quiet through the crash
  s.crash = 1.5; run();
  assert.equal(h.layers.racerEngine, 0); assert.equal(h.layers.speedBuzz, 0);
  // a bump from a rival, a pylon's whoosh, a gate missed
  s.crash = 0; h.fired.length = 0;
  run([{ type: 'bump', impact: 9 }, { type: 'pass', side: 1, dist: 12, speed: 120 }, { type: 'missed', k: 3 }, { type: 'fell', kind: 'deck' }, { type: 'respawn', hold: 0 }]);
  assert.deepEqual(h.ids(), ['bump', 'pylonPass', 'missed', 'fell', 'respawn']);
});

test('a drift: grit while it slides, a snap on the mini-boost; the brake: the left trigger\'s resistance', () => {
  const rs = session(), h = spy(), rh = createRaceHaptics(h);
  fly(rs, rh, { secs: 12, until: (ev, r) => r.race.t > 6 && r.speeder.speed > 60 });
  const s = rs.speeder, run = (inp = {}) => rh.step(rs, 0.016, [], inp);
  assert.ok(s.speed > 40);
  s.drifting = false; run(); assert.equal(h.layers.drift, 0);
  s.drifting = true; s.slip = 0.3; run(); assert.ok(h.layers.drift > 0.5, `${h.layers.drift}`);
  s.drifting = false; h.fired.length = 0;
  s.minied = (s.minied || 0) + 1; run();
  assert.ok(h.ids().includes('miniBoost'), 'a mini-boost snaps');
  run(); assert.equal(h.ids().filter((i) => i === 'miniBoost').length, 1, 'once for one');
  run({ brake: 0 }); assert.equal(h.layers.brake, 0);
  run({ brake: 1 }); assert.ok(h.layers.brake > 0.5, 'braking at speed');
  s.speed = 1; run({ brake: 1 }); assert.ok(h.layers.brake < 0.1, 'and nothing stopped');
});

test('the deck\'s joints click at a rate proportional to the speed', () => {
  const clicks = (speed, secs = 4) => {
    const rs = session(), h = spy(), rh = createRaceHaptics(h);
    fly(rs, rh, { secs: 1, dt: 1 / 60 });
    const s = rs.speeder; s.onDeck = true; s.air = false; s.crash = 0; rs.race.phase = 'run';
    h.fired.length = 0;
    for (let t = 0; t < secs; t += 1 / 60) { s.speed = speed; s.onDeck = true; s.air = false; rh.step(rs, 1 / 60, [], {}); }
    return h.fired.filter((f) => f[0] === 'seam');
  };
  const slow = clicks(40), fast = clicks(80), faster = clicks(160);
  assert.ok(slow.length > 0);
  assert.ok(Math.abs(fast.length / slow.length - 2) < 0.2, `${slow.length} vs ${fast.length}`);
  assert.ok(Math.abs(faster.length / fast.length - 2) < 0.2, `${fast.length} vs ${faster.length}`);
  // one a panel: speed times time over its length
  assert.ok(Math.abs(fast.length - (80 * 4) / RACE_HAPTICS.seam.spacing) <= 1.5);
  assert.ok(fast[0][1] < faster[0][1] + 1e-9 || fast.at(-1)[1] <= faster.at(-1)[1], 'and harder as it goes faster');
  assert.equal(clicks(10).length, 0, 'too slow to feel');
});

test('SPEED EFFECTS scales it: LOW is gentler than MEDIUM, HIGH stronger, the one-offs much less so', () => {
  assert.equal(RACE_HAPTICS.speedScale.length, SPEED_LEVELS.length); assert.equal(RACE_HAPTICS.eventScale.length, SPEED_LEVELS.length);
  const at = (level) => {
    const rs = session({ level }), h = spy(), rh = createRaceHaptics(h);
    fly(rs, rh, { secs: 12, until: (ev, r) => r.race.t > 5 });
    const s = rs.speeder; s.speed = 100; s.rough = 1; s.thr = 1; s.air = false; s.crash = 0; rs.level = level;
    h.fired.length = 0;
    rh.step(rs, 0.016, [{ type: 'knock', kind: 'rock', impact: 30 }, { type: 'gate', speed: 100 }], {});
    return { buzz: h.layers.speedBuzz, rough: h.layers.rough, knock: h.fired.find((f) => f[0] === 'knock')[1] };
  };
  const [lo, mid, hi] = [at(0), at(1), at(2)];
  assert.ok(lo.buzz < mid.buzz && mid.buzz < hi.buzz && lo.rough < mid.rough, JSON.stringify([lo, mid, hi]));
  assert.ok(lo.knock < mid.knock && mid.knock < hi.knock);
  assert.ok(mid.buzz / lo.buzz > hi.knock / lo.knock, 'the continuous effects move more than the one-offs');
  assert.ok(Math.abs(mid.buzz / lo.buzz - RACE_HAPTICS.speedScale[1] / RACE_HAPTICS.speedScale[0]) < 1e-6);
});

test('a rival passing close: a faint cue on its own side (strong motor and left trigger on the left, weak and right on the right); far ones nothing', () => {
  const rs = session(), h = spy(), rh = createRaceHaptics(h);
  fly(rs, rh, { secs: 8, until: (ev, r) => r.race.t > 5 });
  const s = rs.speeder, rival = rs.race.racers.find((r) => !r.player), c = rival.c, cf = Math.cos(s.psi), sf = Math.sin(s.psi);
  const place = (along, lat) => { c.x = s.x + along * cf + lat * sf; c.y = s.y + along * sf - lat * cf; c.z = s.z; c.vx = s.vx - 12 * cf; c.vy = s.vy - 12 * sf; };
  const run = () => rh.step(rs, 0.016, [], {});
  for (const r of rs.race.racers) if (!r.player && r !== rival) { r.c.x = s.x + 900; r.c.y = s.y + 900; }
  place(30, 7); run(); h.fired.length = 0;
  place(6, 7); run(); place(-6, 7); run(); // (starboard: from ahead to behind)
  assert.deepEqual(h.ids().filter((i) => i.startsWith('rival')), ['rivalPassR']);
  h.fired.length = 0;
  place(30, -7); run(); h.fired.length = 0; place(6, -7); run(); place(-6, -7); run();
  assert.deepEqual(h.ids().filter((i) => i.startsWith('rival')), ['rivalPassL']);
  h.fired.length = 0;
  place(30, 40); run(); h.fired.length = 0; place(6, 40); run(); place(-6, 40); run();
  assert.deepEqual(h.ids().filter((i) => i.startsWith('rival')), [], 'far off: nothing');
  // faint by the table: the side cue is weaker than a gate's tick, and its scale is capped
  assert.ok(EFFECTS.rivalPassL.low < EFFECTS.gateTick.high && EFFECTS.rivalPassR.high <= 0.3 && RACE_HAPTICS.rival.scale <= 0.8);
  assert.ok(EFFECTS.rivalPassL.low && !EFFECTS.rivalPassL.high && EFFECTS.rivalPassL.lt && EFFECTS.rivalPassR.high && !EFFECTS.rivalPassR.low && EFFECTS.rivalPassR.rt, 'left: strong motor and left trigger; right: weak motor and right trigger');
});

test('stopped: a paused or finished race silences everything at once, and the mixer is left clean', () => {
  const r = { t: 0, calls: [] };
  const pad = { id: 'p', connected: true, vibrationActuator: { effects: ['dual-rumble'], playEffect(type, p) { r.calls.push({ at: r.t, type, ...p }); return Promise.resolve('complete'); }, reset() { r.calls.push({ at: r.t, type: 'reset' }); return Promise.resolve(); } } };
  const h = createHaptics({ backend: createGamepadRumble({ getGamepads: () => [pad] }, { clock: () => r.t * 1000 }), rng: () => 0 }); h.setLevel('HIGH');
  const rs = session(), rh = createRaceHaptics(h);
  let t = 0;
  for (let i = 0; i < 600; i++) {
    const dt = 1 / 60; t += dt; r.t = t;
    const inp = rs.race.t < 0 ? { steer: 0, throttle: 0, brake: 0, boost: false, drift: false } : { ...rivalInput(rs.race, rs.race.player, dt), boost: rs.race.t > 4 };
    const ev = rs.step(dt, inp); rh.step(rs, dt, ev, inp); h.step(dt);
  }
  assert.ok(r.calls.filter((c) => c.type === 'dual-rumble').length > 30, 'it played');
  assert.ok(Math.max(...r.calls.filter((c) => c.strongMagnitude != null).map((c) => c.strongMagnitude)) <= 1);
  const n = r.calls.length;
  rh.stop();
  assert.ok(r.calls.slice(n).some((c) => c.type === 'reset'), 'the motors are told to stop');
  assert.deepEqual(h.active(), { layers: [], shots: 0 });
  for (let i = 0; i < 60; i++) { r.t += 1 / 60; h.step(1 / 60); }
  assert.equal(r.calls.filter((c) => c.type !== 'reset').length, n, 'and nothing more is sent');
});
