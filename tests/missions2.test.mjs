// The new work on the boards: mining, bounty hunts, war contracts, deliveries to other systems.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { board, ports, check, nextStep, goalPoint, BOARD_S } from '../src/flight/missions.js';
import { ORES } from '../src/flight/mining.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

function stationScene() {
  const s = fresh('missions2-tests');
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)]) {
    if (stationIn(s.space.galaxySeed, c.id, data.space)) return systemScene(s.space.galaxySeed, c.id, data.space, 3e6);
  }
  throw new Error('no station near');
}
const ctx = { ores: ORES, war: { a: 'Vance Shipwrights', b: 'Moreau Holdings' }, nearby: [{ id: 'sys-far', name: 'Kestra 12', portId: 'stn-far', portName: 'Far Port', d: 14.2 }], goods: ['Grain', 'Liquor'], hold: 24 };
const all = (sc, stn, c) => Array.from({ length: 40 }, (_, k) => board(sc, stn, k * BOARD_S, c)).flat();

test('without the flight\'s context the boards are as they were; with it, the new kinds join them', () => {
  const sc = stationScene(), stn = ports(sc)[0];
  const plain = board(sc, stn, 1e6), more = board(sc, stn, 1e6, ctx);
  assert.equal(plain.length, 6);
  assert.deepEqual(more.slice(0, 6), plain, 'the old work unchanged');
  assert.ok([9, 10].includes(more.length), `${more.length}: the three new kinds, and now and then a job inside the port (by the board's own hash)`); // (was exactly 9 with the old galaxy's start system)
  const kinds = new Set(all(sc, stn, ctx).map((m) => m.kind));
  for (const k of ['mining', 'bounty', 'cz', 'delivery']) assert.ok(kinds.has(k), k);
  assert.ok(!all(sc, stn, { ...ctx, war: null }).some((m) => m.kind === 'cz'), 'no war, no war contracts');
});

test('mining: done at the issuer with the ore in the hold', () => {
  const sc = stationScene(), stn = ports(sc)[0];
  const m = all(sc, stn, ctx).find((x) => x.kind === 'mining');
  assert.ok(ORES.some((o) => o.name === m.ore) && m.qty >= 2 && m.reward > 0);
  assert.equal(check(sc, m, [], stn.id, m.deadline - 1, { hold: { [m.ore]: m.qty - 1 } }), null);
  assert.equal(check(sc, m, [], 'elsewhere', m.deadline - 1, { hold: { [m.ore]: m.qty } }), null);
  assert.equal(check(sc, m, [], stn.id, m.deadline - 1, { hold: { [m.ore]: m.qty } }), 'complete');
  assert.equal(nextStep(sc, m, () => [0, 0, 0]).port, stn.id);
});

test('a bounty: its signal off a world; destroyed, back to the issuer', () => {
  const sc = stationScene(), stn = ports(sc)[0];
  const m = { ...all(sc, stn, ctx).find((x) => x.kind === 'bounty') };
  const g = goalPoint(sc, m), b = sc.byId[m.target.bodyId];
  assert.ok(v3.len(v3.sub(g, b.c)) > b.R, 'off the world, not in it');
  assert.ok(nextStep(sc, m, () => null).signal);
  assert.equal(check(sc, m, [], null, m.deadline - 1), null);
  m.killed = true;
  assert.equal(check(sc, m, [], null, m.deadline - 1), 'killed');
  assert.equal(m.stage, 'return');
  assert.equal(check(sc, m, [], stn.id, m.deadline - 1), 'complete');
});

test('a war contract counts the enemy\'s ships; a delivery is done at a port in another system', () => {
  const sc = stationScene(), stn = ports(sc)[0];
  const w = { ...all(sc, stn, ctx).find((x) => x.kind === 'cz') };
  assert.ok([ctx.war.a, ctx.war.b].includes(w.side) && w.side !== w.enemy && w.need >= 3);
  w.kills = w.need - 1;
  assert.equal(check(sc, w, [], null, w.deadline - 1), null);
  w.kills = w.need;
  assert.equal(check(sc, w, [], null, w.deadline - 1), 'fought');
  const d = all(sc, stn, ctx).find((x) => x.kind === 'delivery');
  assert.equal(d.dest.system, 'sys-far');
  assert.ok(ctx.goods.includes(d.commodity) && d.qty >= 2 && d.qty <= ctx.hold);
  assert.ok(d.deadline - 0 > 8 * 3600 - BOARD_S * 40, 'longer to do it');
  assert.equal(check(sc, d, [], 'stn-far', d.deadline - 1, { system: sc.sys.id }), null, 'the right port, the wrong system');
  assert.equal(check(sc, d, [], 'stn-far', d.deadline - 1, { system: 'sys-far' }), 'complete');
});
