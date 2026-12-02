// Jobs inside a port, on foot: the boards offer them where the system has another port, of every kind, with
// the way in; the job moves on once you're out with it done, and is handed in where you took it; the site
// carries the job's names; the outfitter sells what you carry on foot, within what you can carry and afford.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { board, ports, check, nextStep, BOARD_S } from '../src/flight/missions.js';
import { stationIn, baseIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';
import { siteLayout, OP_IDS } from '../src/walk/site.js';
import { footRows, buyFoot, kitOf, newKit, ARMS, THROWN } from '../src/walk/fight.js';

/** A system with both a station and a settlement (so each has the other to send you into). */
function twoPorts() {
  const s = fresh('infiltrate-tests');
  for (const c of [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)]) {
    if (stationIn(s.space.galaxySeed, c.id, data.space) && baseIn(s.space.galaxySeed, c.id, data.space)) { const sc = systemScene(s.space.galaxySeed, c.id, data.space, 3e6); if (ports(sc).length === 2) return sc; } // (just the two: a busier system has more)
  }
  throw new Error('no system with a station and a settlement near');
}
const ctx = { ores: [], war: null, nearby: [], goods: [], hold: 8 };
const jobsAt = (sc, port) => Array.from({ length: 60 }, (_, k) => board(sc, port, k * BOARD_S, ctx)).flat().filter((m) => m.kind === 'infiltrate');

test('where there\'s another port, the boards now and then offer a job inside it, of every kind', () => {
  const sc = twoPorts(), [a, b] = ports(sc);
  const jobs = jobsAt(sc, a);
  assert.ok(jobs.length >= 20, `only ${jobs.length} in 60 boards`);
  assert.deepEqual([...new Set(jobs.map((m) => m.op))].sort(), [...OP_IDS].sort());
  for (const m of jobs) {
    assert.equal(m.dest.id, b.id, 'into the other port');
    assert.ok([1, 2, 3].includes(m.level) && m.reward >= 19000 && m.deadline > 0);
    assert.match(m.text, b.kind === 'base' ? /service tunnel/ : /service lock/);
  }
  // and the other way: from the settlement into the station
  assert.ok(jobsAt(sc, b).every((m) => m.dest.id === a.id && /service lock/.test(m.text)));
  // a board with ctx still has its other kinds as before
  assert.ok(board(sc, a, 0, ctx).filter((m) => m.kind !== 'infiltrate').length >= 6);
});

test('the job waits for you to come out with it done, then goes back to where you took it', () => {
  const sc = twoPorts(), [a] = ports(sc);
  const m = { ...jobsAt(sc, a)[0] };
  const at = (id) => [0, 0, id === m.dest.id ? 1 : 2];
  assert.equal(nextStep(sc, m, at).port, m.dest.id);
  assert.equal(check(sc, m, [], m.dest.id, 0), null, 'being there is not doing it');
  m.done = true;
  assert.equal(check(sc, m, [], m.dest.id, 0), 'infiltrated');
  assert.equal(m.stage, 'return');
  assert.equal(nextStep(sc, m, at).port, m.issuer.id);
  assert.equal(check(sc, m, [], m.issuer.id, 0), 'complete');
});

test('the site carries the job\'s own names: who is held, who is the target, what is in the vault', () => {
  const port = { id: 'stn:1', name: 'Quill Hub', faction: 'cobalt', kind: 'station' };
  const r = siteLayout({ seed: 2, port, op: 'rescue', id: 'j1', who: 'Mara Hollis' });
  assert.equal(r.npcs.find((q) => q.id === 'captive').name, 'Mara Hollis');
  assert.equal(r.site.goal.name, 'Mara Hollis');
  const e = siteLayout({ seed: 2, port, op: 'eliminate', id: 'j2', who: 'Teo Varela' });
  assert.equal(e.site.guards.find((g) => g.target).name, 'Teo Varela');
  assert.equal(siteLayout({ seed: 2, port, op: 'steal', id: 'j3', what: 'a ledger core' }).site.goal.name, 'a ledger core');
});

test('the outfitter sells what you carry on foot: weapons once, grenades and medkits up to four, within your credits', () => {
  const p = { credits: 20000, outfit: {} };
  const rows = () => footRows(kitOf(p)), row = (id) => rows().find((r) => r.id === `foot:${id}`);
  assert.deepEqual(kitOf(p), newKit(), 'a new pilot\'s kit');
  assert.ok(row('tack').fitted && !row('arc').fitted);
  assert.match(buyFoot(p, row('arc')), /Bought/);
  assert.equal(p.credits, 20000 - ARMS.arc.price);
  assert.ok(row('arc').fitted && kitOf(p).ammo.arc === ARMS.arc.mag * 3);
  assert.match(buyFoot(p, row('arc')), /You have/);
  for (let i = 0; i < 5; i++) buyFoot(p, row('emp'));
  assert.equal(kitOf(p).thrown.emp, 4, 'four at most');
  const before = p.credits;
  assert.ok(row('ammo').price > 0);
  buyFoot(p, row('ammo'));
  assert.equal(row('ammo').price, 0, 'made up');
  assert.ok(p.credits < before);
  p.credits = 10;
  assert.equal(buyFoot(p, row('bulwark')), 'Not enough credits.');
  assert.equal(kitOf(p).shield, 'none');
  assert.ok(Object.keys(THROWN).every((k) => row(k)));
});
