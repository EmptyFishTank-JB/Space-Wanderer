// The longer boarding before a race (RACE.park, RACE.board, gridLead): the grid sits parked with the canopies and doors open for RACE.park s, then each craft's boarding plays at about real time
// and is done at the go (it used to run 2.2x from the first moment of the 4.2 s count and finish after 1.4 s); the race's own clock and every racer wait through the parked phase. Ground and tube.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { RACE, gridLead } from '../src/flight/race.js';
import { BOARD, boardPre, boardingOf } from '../src/vehicles/boarding.js';
import { RaceSession } from '../src/flight/racesession.js';
import { TubeSession } from '../src/flight/tubesession.js';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id);
const mission = board(scene, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
const GO = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
const CRAFTS = ['hover-racer', 'hover-saucer', 'hover-sphere'];
const ground = (craft) => new RaceSession({ scene, body, track: trackFromSpec(scene, mission.track), name: 'You', rivals: 2, seed: 'bl', level: 1, camLag: 0, craft });
const tube = (craft) => new TubeSession({ scene, body, track: trackFromSpec(scene, { kind: 'tube', seed: 'bl', baseId: base.id }), craft, rivals: 2, seed: 'bl' });
const uOf = (S) => S.skids.get(S.race.player.id).u;
const pos = (S) => S.race.racers.map((r) => [r.c.x ?? r.c.s, r.c.y ?? r.c.th]);

test('the constants: a parked phase of about 3 s, boarding over about 8.5 s (about real time), the lead before the 4.2 s count is what is left over', () => {
  assert.equal(RACE.park, 3);
  assert.equal(RACE.board, BOARD.window);
  assert.ok(Math.abs(gridLead() - (RACE.park + RACE.board - RACE.countdown)) < 1e-9);
  for (const c of CRAFTS) { const B = boardingOf(c); if (B) assert.ok(boardPre(B) <= RACE.park + RACE.board, `${c}: its boarding fits in the grid's time`); }
});

for (const [name, make] of [['ground', ground], ['tube', tube]]) {
  test(`${name}: parked open for the park time, boarding at real time ending at the go, closed at the go; the race's clock and the racers wait`, () => {
    for (const c of CRAFTS) {
      const S = make(c), B = boardingOf(c);
      if (!B) continue;
      const pre = boardPre(B), t0 = S.race.t, p0 = JSON.stringify(pos(S));
      let t = 0, uPark = 0, uMid = null, atGo = null;
      while (S.race.phase === 'grid' && t < 30) {
        S.step(1 / 60, GO, { x: 0, y: 0, behind: false }); t += 1 / 60;
        if (t < RACE.park - 0.05) uPark = Math.max(uPark, uOf(S));
        if (uMid == null && t >= RACE.park + RACE.board - pre / 2) uMid = uOf(S); // (halfway through its own boarding, which starts as late as ends it at the go)
        if (t < gridLead() - 0.05) { assert.equal(S.race.t, t0, 'the race clock waits through the lead'); assert.equal(JSON.stringify(pos(S)), p0, 'nobody moves'); }
      }
      atGo = uOf(S);
      assert.equal(uPark, 0, `${c}: parked and open`);
      assert.ok(uMid > pre * 0.3 && uMid < pre * 0.7, `${c}: boarding half done half way through it (u ${uMid} of ${pre})`);
      assert.ok(atGo >= pre - 0.3, `${c}: closed by the go (u ${atGo} of ${pre})`);
      assert.ok(Math.abs(t - (RACE.park + RACE.board)) < 0.3, `${c}: the go comes after the park and the boarding (${t.toFixed(2)} s)`);
    }
  });
}

test('a session with lead 0 keeps the old grid (the count alone)', () => {
  const S = new RaceSession({ scene, body, track: trackFromSpec(scene, mission.track), name: 'You', rivals: 1, seed: 'bl', level: 1, camLag: 0, craft: 'hover-racer', lead: 0 });
  let t = 0; while (S.race.phase === 'grid' && t < 30) { S.step(1 / 60, GO, { x: 0, y: 0, behind: false }); t += 1 / 60; }
  assert.ok(Math.abs(t - RACE.countdown) < 0.1);
});
