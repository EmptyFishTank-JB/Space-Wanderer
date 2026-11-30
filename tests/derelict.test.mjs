// Derelicts: a hulk gone quiet off a world, on the boards now and then; inside, dark decks with no locks
// and no security, and the Ossuar's brood (drones, stalkers, a warden in the hold) that hunt by sound, come
// straight at you, claw at arm's length and never call anyone; the flight recorder on the bridge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { board, ports, check, nextStep, goalPoint, BOARD_S } from '../src/flight/missions.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';
import { siteLayout, armSite } from '../src/walk/site.js';
import { buildWorld, walkable } from '../src/walk/world.js';
import { makeFight, stepFight, noise, doGoal, canLeave, newKit } from '../src/walk/fight.js';

const hulk = { id: 'drl:1', name: 'Patient Ledger', faction: null, kind: 'derelict' };
function setup(seed = 3, level = 2) {
  const L = siteLayout({ seed, port: hulk, op: 'recorder', level, id: `d${seed}` });
  const w = buildWorld(L, data); armSite(w, L); w.npcs = L.npcs;
  return { L, w, f: makeFight(w, L, newKit(), 5) };
}
const at = (room, x, y) => ({ x, y, z: 0, eye: [x, y, 1.62], room, crouch: false, moving: false, run: false });

test('a derelict is dark decks with no locks and no security, the brood aboard, the recorder on the bridge', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { L, w } = setup(seed, 1 + (seed % 3));
    assert.deepEqual(w.problems, []);
    assert.ok(w.dark, 'its emergency lights');
    assert.equal(L.site.goal.room, 'st_bridge');
    assert.equal(L.site.goal.name, 'The flight recorder');
    assert.ok(L.doors.every((d) => !d.lock), 'dead doors, not locked ones');
    assert.ok(!w.rooms.st_security && !L.site.lockers.length && !L.site.consoles.length);
    assert.ok(L.site.guards.length >= 5);
    for (const g of L.site.guards) {
      assert.equal(g.person.species, 'ossuar');
      assert.ok(g.melee && !g.weapon && g.shield === 0 && g.hp >= 70);
      for (const p of [g.post, ...g.route].filter(Boolean)) assert.ok(walkable(w, 'site', p.x, p.y), `${g.name} in a wall`);
    }
    assert.equal(L.site.guards.filter((g) => g.person.role === 'warden').length >= 1, true, 'a warden');
  }
});

test('the brood hears farther than a guard, comes straight at you, claws at arm\'s length, and calls no one', () => {
  const { f } = setup();
  const g = f.guards.find((q) => q.route.length) || f.guards[2];
  for (const o of f.guards) if (o !== g) { o.down = 'out'; o.x = -100; o.y = -100; }
  g.route = []; g.post = { room: 'st_south', x: 12, y: 1.5, yaw: Math.PI / 2 }; g.x = 12; g.y = 1.5; g.room = 'st_south'; g.yaw = Math.PI / 2;
  // a needler's few meters of sound, from farther than a guard would hear it
  noise(f, [19, 1.5, 1.5], 5);
  assert.notEqual(g.state, 'patrol', 'heard it');
  // then you, in the open: it's on you, and its claws are
  let hurt = 0;
  for (let i = 0; i < 200 && hurt === 0; i++) for (const e of stepFight(f, 0.05, at('st_south', 22, 1.5))) if (e.kind === 'hurt' && e.src === g.id) hurt++;
  assert.ok(hurt > 0, 'clawed');
  assert.ok(Math.hypot(g.x - 22, g.y - 1.5) < 1.5);
  assert.equal(f.alarm, false, 'nobody to call');
});

test('pull the recorder and you can leave by the collar', () => {
  const { f } = setup();
  for (const g of f.guards) g.down = 'out';
  assert.ok(!canLeave(f));
  assert.match(doGoal(f), /flight recorder/);
  stepFight(f, 0.1, at('st_lock', -7.5, 9));
  assert.ok(canLeave(f));
});

test('the boards offer a derelict now and then, a signal off a world, recovered once you come back with it', () => {
  const s = fresh('derelict-tests');
  let sc = null;
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)]) if (stationIn(s.space.galaxySeed, c.id, data.space)) { sc = systemScene(s.space.galaxySeed, c.id, data.space, 3e6); break; }
  const port = ports(sc)[0], ctx = { ores: [], war: null, nearby: [], goods: [], hold: 8 };
  const jobs = Array.from({ length: 60 }, (_, k) => board(sc, port, k * BOARD_S, ctx)).flat().filter((m) => m.kind === 'derelict');
  assert.ok(jobs.length >= 10, `only ${jobs.length}`);
  const m = { ...jobs[0] };
  assert.ok(['mule', 'heron', 'barrow'].includes(m.hulk.cls) && m.reward > 0 && /flight recorder/.test(m.text));
  const p = goalPoint(sc, m), step = nextStep(sc, m, () => null);
  assert.ok(p && step.signal, 'a signal to drop out at');
  assert.ok(Math.hypot(step.p[0] - p[0], step.p[1] - p[1], step.p[2] - p[2]) < 1e-6, 'pointing at the hulk');
  assert.equal(check(sc, m, [], null, 0), null);
  m.done = true;
  assert.equal(check(sc, m, [], null, 0), 'recovered');
  assert.equal(check(sc, m, [], m.issuer.id, 0), 'complete');
});
