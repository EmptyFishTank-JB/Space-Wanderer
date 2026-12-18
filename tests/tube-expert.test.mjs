// The tube balance expert (tubedriver.js tubeExpert: the rivals' racing-line driver at skill EXPERT_SKILL): the same every run, per craft, and cleaner than the centered tubeDriver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newTubeRace, stepTubeRace, tubeDriver } from '../src/flight/tuberace.js';
import { tubeExpert, tubeSkill, EXPERT_SKILL } from '../src/flight/tubedriver.js';
import { tubeLine, speedPlan } from '../src/flight/tubeline.js';
import { handlingOf } from '../src/flight/speeder.js';
import { TIERS } from '../src/flight/race.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt), base = scene.bases[0];
const track = (seed) => trackFromSpec(scene, { kind: 'tube', seed, baseId: base.id });
const lap = (tr, craft, driver) => {
  const r = newTubeRace(tr, { craft, practice: true, laps: 1, env: { g: scene.byId[base.bodyId].g } }); let knocks = 0;
  for (let i = 0; i < 60 * 300 && r.player.finished == null; i++) for (const e of stepTubeRace(r, 1 / 60, driver(r))) if (e.type === 'knock' && e.kind === 'wall') knocks++;
  return { t: r.player.finished, knocks };
};

test('the expert is deterministic: the same lap to the frame, run twice', () => {
  const a = lap(track('t2'), 'hover-saucer', tubeExpert), b = lap(track('t2'), 'hover-saucer', tubeExpert);
  assert.ok(a.t > 10); assert.equal(a.t, b.t); assert.equal(a.knocks, b.knocks);
});

test('it scrapes much less than the centered driver (at most 2 wall knocks a lap in any craft; the centered one 2 to 6) and laps no slower on the second track', () => {
  for (const seed of ['t1', 't2']) {
    const tr = track(seed); let ek = 0, ck = 0;
    for (const craft of ['hover-racer', 'hover-sphere', 'hover-outrigger', 'hover-pill']) {
      const e = lap(tr, craft, tubeExpert), c = lap(tr, craft, tubeDriver);
      assert.ok(e.knocks <= 2, `${seed} ${craft}: ${e.knocks} knocks`); ek += e.knocks; ck += c.knocks;
      if (seed === 't2') assert.ok(e.t < c.t * 1.02, `${craft}: expert ${e.t.toFixed(1)} against centered ${c.t.toFixed(1)}`);
    }
    assert.ok(ek * 2 < ck, `${seed}: ${ek} knocks against ${ck}`);
  }
});

test('it is per craft: each craft has its own line and speed plan from its handling, and the expert sits above every rival tier without touching their numbers', () => {
  const tr = track('t1'), plans = ['hover-sphere', 'hover-outrigger'].map((c) => { const P = handlingOf(c); return speedPlan(tubeLine(tr, P), P, tubeSkill(EXPERT_SKILL).q, tubeSkill(EXPERT_SKILL).brakeUse, 3.7).v; });
  assert.ok(plans[0].some((v, i) => Math.abs(v - plans[1][i]) > 1), 'the plans differ by craft');
  assert.ok(EXPERT_SKILL > Math.max(...TIERS.map((t) => t.s)) + 0.15 && tubeSkill(1.2).openK === 1.45 && tubeSkill(1.2).q < tubeSkill(EXPERT_SKILL).q);
});
