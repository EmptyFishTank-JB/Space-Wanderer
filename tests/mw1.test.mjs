import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { MW1, MW1_SEED, worldStore } from '../src/space/world.js';
import { starById, neighbors, systemName, starVariant, dist3 } from '../src/space/galaxy.js';
import { inhabited, mw1Start, stationIn, MW1_REGIONS } from '../src/space/ports.js';
import { mavisAt } from '../src/space/authored.js';
import { getSystem } from '../src/space/system.js';
import { systemScene } from '../src/flight/world3d.js';
import { validSave } from '../src/flight/savegame.js';

const S = MW1_SEED, sp = data.space;

test('the Milky Way is the one galaxy: a fresh voyage begins in it, on a generated star', () => {
  const s = fresh('mw1-only');
  assert.equal(s.space.galaxySeed, S);
  assert.ok(/^mw1:-?\d+\.-?\d+\.-?\d+\.\d+$/.test(s.space.systemId), 'a Milky Way id');
  assert.equal(starById(s.space.galaxySeed, s.space.systemId, sp).id, s.space.systemId);
});

test('real stars by their ids, at their distances, the same in the lookups and the jumps', () => {
  const sol = starById(S, 'real:sol', sp), ac = starById(S, 'real:alpha-centauri', sp);
  assert.equal(sol.name, 'Sol');
  assert.equal(systemName(S, 'real:sol'), 'Sol');
  assert.equal(starVariant(S, 'real:sirius', 'A', sp), null);
  const near = neighbors(S, [0, 0, 0], 10, sp), n = near.find((x) => x.id === 'real:alpha-centauri');
  assert.ok(n && Math.abs(n.dist - 4.37) < 1e-9 && Math.abs(dist3(sol.pos, ac.pos) - 4.37) < 1e-9);
  assert.equal(near[0].name, 'Proxima Centauri');
  // a generated star by its id, from its cube
  const g = neighbors(S, [0, 0, 0], 25, sp).find((x) => !x.real);
  assert.ok(g.id.startsWith('mw1:'));
  assert.deepEqual(starById(S, g.id, sp).pos, g.pos);
  assert.throws(() => starById(S, 'mw1:0.0.0.99999', sp));
});

test('a career starts in a settled, generated system near Sol with a station; Mavis is on a generated star too', () => {
  const st = mw1Start(S, sp);
  assert.ok(st && !st.real && (st.cls === 'G' || st.cls === 'K'));
  const who = inhabited(S, st);
  assert.ok(who && !who.outpost && stationIn(S, st.id, sp));
  assert.ok(st.dist < 60);
  const sys = getSystem(S, st.id, sp);
  assert.ok(sys.bodies.length > 0);
  assert.ok(systemScene(S, st.id, sp, 0).station, 'a station to be docked at');
  const m = mavisAt(S, sp);
  assert.ok(m && m.systemId.startsWith('mw1:'), 'Mavis on a generated star');
  for (const r of ['real:sol', 'real:alpha-centauri', 'real:sirius']) assert.ok(dist3(starById(S, m.systemId, sp).pos, starById(S, r, sp).pos) > 1);
});

test('settled space is finite: Sol is home, the regions are few, the far disk is empty of people', () => {
  assert.deepEqual(inhabited(S, starById(S, 'real:sol', sp)), { faction: 'meridian', outpost: false, pop: 1 });
  assert.ok(MW1_REGIONS.length < 12);
  const far = neighbors(S, [12000, 3000, 0], 25, sp);
  assert.ok(far.length > 0);
  assert.equal(far.filter((s) => inhabited(S, s)).length, 0, 'nobody 12,000 ly toward the core');
});

test('a saved flight says which galaxy it is in, and one from the old galaxy is refused (the career moves instead)', () => {
  const ok = { v: 1, seed: S, world: MW1, systemId: 'real:sol', mt0: 0, t: 0, ship: { fr: { kind: 'star' }, p: [0, 0, 0], v: [0, 0, 0], f: [1, 0, 0], u: [0, 0, 1] } };
  assert.ok(validSave(ok));
  assert.ok(!validSave({ ...ok, world: undefined }), 'a Milky Way seed with no world is not a Milky Way save');
  assert.ok(!validSave({ ...ok, seed: 12345, world: undefined }), 'an old save: no longer flown');
  assert.ok(!validSave({ ...ok, seed: 12345 }));
  assert.ok(!validSave({ ...ok, world: 'legacy' }));
});

test('the career keeps its keys under the Milky Way\'s prefix, the settings alone left where they are', () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
  const b = mem(); b.setItem('terrarium.pilot', '{}');
  const w = worldStore(b);
  assert.equal(w.getItem('terrarium.pilot'), null, 'the old keys are not the career\'s');
  w.setItem('terrarium.pilot', '{"v":1}');
  assert.equal(b.getItem('terrarium.pilot'), '{}', 'untouched');
  assert.equal(b.getItem('terrarium.mw1.pilot'), '{"v":1}');
  w.setItem('space-wanderer.uiSize', '0.7');
  assert.equal(b.getItem('space-wanderer.uiSize'), '0.7', 'a key outside the career\'s prefix is as it is');
  assert.equal(MW1, 'milky-way-v1');
});
