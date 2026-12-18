// TUBE races: the power-ups help those behind (no overcharge snowball). Each racer takes each pickup for himself (the leader cannot deny the field); what a pickup gives goes by place and gap to the
// leader (the leader a refill, a weak overcharge near the front, a stronger and longer one the farther back, the last the most); it is deterministic per race seed; the time trial is as it was; the
// driver does not detour for a refill when leading; the HUD says what it gave.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { POWER, powerGrant, powerStanding, takePowerupsFor, tickPowerups, takePowerups, stepTube } from '../src/flight/tubephys.js';
import { newTubeRace, stepTubeRace, grantFor } from '../src/flight/tuberace.js';
import { tubeInput } from '../src/flight/tubedriver.js';
import { tubeLine } from '../src/flight/tubeline.js';
import { powerText } from '../src/flight/tubesession.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0];
const GEN = trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id });
const race8 = (seed = 'c1') => newTubeRace(GEN, { craft: 'hover-racer', laps: 1, seed, rivals: 7 });
const atPickup = (r, p) => { r.c.x = p.p[0]; r.c.y = p.p[1]; r.c.z = p.p[2]; r.c.fell = null; };
/** Spread the racers along the line by the gaps (m behind the first), first racer ahead. */
const spread = (race, gaps) => race.racers.forEach((r, i) => { r.c.sTotal = 3000 - gaps[i]; r.c.speed = 60; });

test('a pickup is taken per racer: the leader taking it does not take it from the others, and each has his own respawn', () => {
  const race = race8(), [a, b] = race.racers, over = race.power.find((p) => p.kind === 'over');
  spread(race, [0, 100, 200, 300, 400, 500, 600, 700]);
  atPickup(a, over); atPickup(b, over);
  const ga = takePowerupsFor(race.power, a, (p, r) => grantFor(race, r, p));
  assert.equal(ga.length, 1, 'the first takes it');
  assert.equal(takePowerupsFor(race.power, a, (p, r) => grantFor(race, r, p)).length, 0, 'not again until it is back');
  const gb = takePowerupsFor(race.power, b, (p, r) => grantFor(race, r, p));
  assert.equal(gb.length, 1, 'the other still can: the first did not deny it');
  assert.equal(gb[0].id, over.id);
  tickPowerups(race.power, POWER.respawn + 0.1);
  assert.equal(takePowerupsFor(race.power, a, (p, r) => grantFor(race, r, p)).length, 1, 'and back for him after the respawn');
  // (the player's clock is p.back, which the drawing reads; a rival's is his own)
  assert.ok(over.back > 0 === a.player || over.backs[a.id] > 0);
});

test('what a pickup gives goes by place and gap: leaders a refill, the farther back the longer and harder the overcharge, the last the strongest', () => {
  const race = race8();
  spread(race, [0, 10, 50, 120, 250, 400, 600, 900]);
  const st = race.racers.map((r) => powerStanding(race.racers, r));
  assert.deepEqual(st.map((s) => s.place), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (let i = 1; i < 8; i++) assert.ok(st[i].f >= st[i - 1].f, 'the farther back, the greater');
  const over = st.map((s) => powerGrant('over', s));
  assert.equal(over[0].kind, 'boost', 'the leader gets a refill'); assert.equal(over[0].tier, 'refill');
  assert.ok(over[1].kind === 'boost' || over[1].time <= POWER.catchup.weak.time + 1e-9, 'near the front: a refill or a weak short one at most');
  for (let i = 3; i < 8; i++) { assert.equal(over[i].kind, 'over'); assert.ok(over[i].time >= over[i - 1].time && over[i].pull >= over[i - 1].pull, `place ${i + 1} gets at least what ${i} does`); }
  assert.ok(over[7].time > POWER.over.time && over[7].pull > POWER.over.pull, 'the last gets more than the standard overcharge');
  assert.ok(over[7].time > over[2].time * 1.5 && over[7].time <= POWER.catchup.max.time * (1 + POWER.catchup.jitter), 'capped, and well over a near-front one');
  // the gap counts: the same place, farther behind in seconds, gets more
  const near = powerGrant('over', { place: 5, n: 8, gap: 1, f: 0.65 * (1 / 8) + 0.35 * 0.5 }), far = powerGrant('over', { place: 5, n: 8, gap: 8, f: 0.65 + 0.35 * 0.5 });
  assert.ok(far.time > near.time);
  // a boost crystal is the poorer of the two for the one behind, and a refill for those who are not far back
  assert.equal(powerGrant('boost', st[1]).kind, 'boost'); assert.ok(powerGrant('boost', st[7]).time < over[7].time && powerGrant('boost', st[7]).kind === 'over');
  // really taken: the craft gets that overcharge
  const last = race.racers[7], lead = race.racers[0], p = race.power.find((q) => q.kind === 'over');
  atPickup(last, p); atPickup(lead, p);
  const eL = takePowerupsFor(race.power, last, (q, r) => grantFor(race, r, q))[0], eF = takePowerupsFor(race.power, lead, (q, r) => grantFor(race, r, q))[0];
  assert.equal(eF.kind, 'boost'); assert.equal(lead.c.boost, 1);
  assert.equal(eL.kind, 'over'); assert.ok(last.c.ov > POWER.over.time && last.c.ovPull > POWER.over.pull && last.c.ov > 1e-9);
  assert.ok(eL.time > 3.5, `the last place's overcharge is long: ${eL.time}`); // (> 3.5, was > 5: the catch-up overcharge tops out at 4.5 s now, not 7)
});

test('the overcharge pulls harder in the craft when it is stronger (the grant\'s pull is used by the physics)', () => {
  const run = (ovPull) => { const q = newTubeRace(GEN, { craft: 'hover-racer', laps: 1, seed: 'ph' }), c = q.player.c; c.v = 80; c.ov = 3; c.ovPull = ovPull; for (let i = 0; i < 60; i++) stepTube(c, { throttle: 1, steer: 0 }, 1 / 60, q.env); return c.v; };
  assert.ok(run(1.8) > run(1.15) + 0.5, 'a harder pull is quicker');
});

test('the grant is deterministic per race seed: the same race gives the same overcharges, a different seed may shake them differently', () => {
  const run = (seed) => { const r = race8(seed), out = []; for (let i = 0; i < 60 * 70 && r.phase !== 'done'; i++) for (const e of stepTubeRace(r, 1 / 60, tubeInput(r, r.player, 1 / 60))) if (e.type === 'power') out.push([i, e.by || 'you', e.kind, e.tier, e.time.toFixed(4)].join(':')); return out; };
  const a = run('d1'), b = run('d1');
  assert.ok(a.length > 5, `power-ups were taken (${a.length})`);
  assert.deepEqual(a, b);
  const r = race8('d2'), p = r.power[1]; spread(r, [0, 10, 50, 120, 250, 400, 600, 900]);
  assert.deepEqual(grantFor(r, r.racers[5], p), grantFor(r, r.racers[5], p));
});

test('the time trial is as it was: the pickup is shared, the overcharge standard (4.5 s, the boost pull times 1.55), the boost refills', () => {
  const tt = newTubeRace(GEN, { craft: 'hover-racer', laps: 1, seed: 'tt' });
  assert.ok(tt.practice && tt.racers.length === 1);
  assert.deepEqual(powerGrant('over', null), { kind: 'over', tier: 'standard', time: 3, pull: 1.3, f: 1 }); // (3 s and 1.3, were 4.5 and 1.55: the overcharge is weaker now)
  const over = tt.power.find((p) => p.kind === 'over'), boost = tt.power.find((p) => p.kind === 'boost'), c = tt.player.c;
  atPickup(tt.player, over); tt.phase = 'run';
  const evs = []; for (let k = 0; k < 2; k++) { evs.push(...takePowerups(tt.power, c)); }
  assert.equal(evs.length, 1); assert.equal(c.ov, POWER.over.time); assert.equal(over.back, POWER.respawn);
  // through the race itself: the event has no tier, the HUD line is the old one
  c.boost = 0.2; atPickup(tt.player, boost);
  const out = stepTubeRace(tt, 1 / 60, { throttle: 0, steer: 0 });
  void out;
  assert.equal(powerText({ type: 'power', kind: 'over', time: 4.5 }), 'OVERCHARGE: 5 S OF SPEED');
  assert.equal(powerText({ type: 'power', kind: 'boost' }), 'BOOST REFILL: BOOST FULL');
  // (and the race's own: a time trial uses the shared list, the ids are the list's)
  assert.ok(!tt.power.some((p) => p.backs), 'no per-racer clocks in a time trial');
});

test('the HUD says what a pickup gave: a refill, a weak overcharge, a catch-up overcharge', () => {
  assert.equal(powerText({ kind: 'boost', tier: 'refill' }), 'BOOST REFILL: BOOST FULL');
  assert.equal(powerText({ kind: 'over', tier: 'weak', time: 1.5 }), 'SHORT OVERCHARGE: 2 S');
  assert.equal(powerText({ kind: 'over', tier: 'catchup', time: 6.2 }), 'CATCH-UP OVERCHARGE: 6 S OF SPEED');
});

test('the driver: a leader does not go for a refill, one far behind goes for an overcharge', () => {
  // (stand still 10 m before each crystal of a kind, the racer at a place; what the driver decided about the crystal it looks at)
  const probe = (gaps, who, kind) => {
    const out = [];
    for (const pk of GEN.pickups.filter((p) => p.kind === kind)) {
      const race = race8('drv'); race.phase = 'run'; race.t = 5;
      const me = race.racers[who]; me.skill = 1; me.ai = null;
      spread(race, gaps);
      Object.assign(me.c, { s: pk.s - 10, th: pk.th, v: 0, speed: 0, fell: null, air: false, crash: 0 });
      tubeInput(race, me, 1 / 60);
      const line = tubeLine(race.track, me.c.P), i0 = Math.floor((((me.c.s + 10) % line.L) + line.L) % line.L / line.ds) % line.N;
      const sk = me.ai.seek.get(me.lap * 64 + line.pick[i0]);
      if (sk) out.push(sk);
    }
    return out;
  };
  const lead = probe([0, 100, 200, 300, 400, 500, 600, 700], 0, 'boost');
  assert.ok(lead.length >= 3 && lead.every((k) => k.go === false), 'the leader does not detour for a refill');
  const back = probe([0, 100, 200, 300, 400, 500, 600, 900], 7, 'over');
  assert.ok(back.some((k) => k.go === true), 'the last place seeks an overcharge where it can use it');
  const mid = probe([0, 100, 200, 300, 400, 500, 600, 900], 7, 'boost');
  assert.ok(mid.some((k) => k.go === true), 'and the last place goes for a boost crystal too (it gives him an overcharge)');
});

test('in a seeded race of eight the overcharges taken are spread across the places, not the leader\'s', () => {
  const byPlace = Array(8).fill(0);
  for (const seed of ['s1', 's2', 's3', 's4']) {
    const r = race8(seed);
    for (let i = 0; i < 60 * 150 && r.phase !== 'done'; i++) for (const e of stepTubeRace(r, 1 / 60, tubeInput(r, r.player, 1 / 60))) if (e.type === 'power' && e.kind === 'over') byPlace[r.racers.find((x) => (e.by ? x.id === e.by : x.player)).place - 1]++;
  }
  const n = byPlace.reduce((x, y) => x + y, 0);
  assert.ok(n >= 12, `overcharges were taken: ${n}`);
  assert.ok(byPlace[0] <= 0.1 * n, `the leader took few (${byPlace})`);
  assert.ok(byPlace[0] + byPlace[1] < 0.4 * n, `the front two took under 40% (${byPlace})`);
  assert.ok(byPlace.filter((v) => v > 0).length >= 5, `taken at five places or more (${byPlace})`);
  assert.ok(byPlace.slice(4).reduce((x, y) => x + y, 0) > byPlace.slice(0, 4).reduce((x, y) => x + y, 0), 'more by the back half than the front');
});
