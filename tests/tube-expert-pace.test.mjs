// The tube expert carries the speed the tube allows (tubeline.js speedPlan from the bend's press and the pads' load, the boost lit wherever the plan wants more, no throttle cap),
// so it laps faster than the plain centered driver on the generated tracks and the Lava Noodle in nearly every craft. And the rival tiers sit near it: ACE a few percent off, PRO close, ROOKIE a long way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { newTubeRace, stepTubeRace, tubeDriver } from '../src/flight/tuberace.js';
import { tubeExpert, tubeInput } from '../src/flight/tubedriver.js';
import { TIERS } from '../src/flight/race.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt), base = scene.bases[0], g = scene.byId[base.bodyId].g;
const NOODLE = JSON.parse(fs.readFileSync(new URL('../assets/models/lava-noodle/track.json', import.meta.url), 'utf8'));
const TRACKS = [['t1', trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id })], ['t2', trackFromSpec(scene, { kind: 'tube', seed: 't2', baseId: base.id })], ['the Lava Noodle', trackFromSpec(scene, { kind: 'tube', seed: 'x', baseId: base.id, file: NOODLE })]];
const CRAFTS = ['hover-racer', 'hover-saucer', 'hover-sphere', 'hover-talon', 'hover-outrigger', 'hover-eleven', 'hover-pill'];
const lap = (tr, craft, drive, skill) => {
  const r = newTubeRace(tr, { craft, practice: true, laps: 1, env: { g } });
  if (skill) r.player.skill = skill;
  for (let i = 0; i < 60 * 300 && r.player.finished == null; i++) stepTubeRace(r, 1 / 60, drive(r));
  return r.player.finished;
};

test('the expert laps faster than the centered driver: on t1, t2 and the Lava Noodle, in at least six of the seven craft each, and never more than 3% slower', () => {
  for (const [name, tr] of TRACKS) {
    let faster = 0;
    for (const craft of CRAFTS) {
      const e = lap(tr, craft, tubeExpert), c = lap(tr, craft, tubeDriver);
      if (e < c) faster++;
      assert.ok(e < c * 1.03, `${name} ${craft}: expert ${e.toFixed(1)} against centered ${c.toFixed(1)}`);
    }
    assert.ok(faster >= 6, `${name}: the expert is faster in ${faster} of 7`);
  }
});

test('the tiers sit near the expert: ACE within 8%, PRO within 18% and ahead of ROOKIE, ROOKIE at least 12% slower (the racer, on every track)', () => {
  for (const [name, tr] of TRACKS) {
    const e = lap(tr, 'hover-racer', tubeExpert), t = TIERS.map((T) => lap(tr, 'hover-racer', (r) => tubeInput(r, r.player, 1 / 60), T.s));
    const [rook, pro, ace] = t.map((x) => x / e);
    assert.ok(ace < 1.08 && ace > 0.99, `${name}: ACE ${ace.toFixed(3)}`);
    assert.ok(pro < 1.18 && pro > ace, `${name}: PRO ${pro.toFixed(3)}`);
    assert.ok(rook > 1.12 && rook > pro, `${name}: ROOKIE ${rook.toFixed(3)}`);
  }
});
