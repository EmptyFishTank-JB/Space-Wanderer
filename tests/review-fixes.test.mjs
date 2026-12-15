// Fixes from Codex's December review: the terrain cache knows which system a world is in; a sandbox flight writes
// nothing of the career; the atlas counts earth-like worlds as water worlds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, solid, relief, v3 } from '../src/flight/world3d.js';
import { groundGrids } from '../src/flight/ground.js';
import { readOnlyStore, loadProfile, saveProfile, newProfile } from '../src/flight/career.js';
import { bodiesOf } from '../src/space/atlas.js';

const s = fresh('review-fixes'), seed = s.space.galaxySeed;
const near = [{ id: s.space.systemId }, ...neighbors(seed, s.space.pos, 200, data.space)];

test('two systems\' worlds with the same local ID each get their own ground from the terrain cache', () => {
  const both = [];
  for (const c of near) {
    const sc = systemScene(seed, c.id, data.space, 0), b = sc.byId.p0;
    if (b && solid(b) && b.relief > 0 && (!both.length || Math.abs(b.R - both[0].R) > 50)) both.push(b);
    if (both.length === 2) break;
  }
  assert.equal(both.length, 2, 'two solid p0 worlds of different sizes');
  const nb = [0, 0, 1]; // (a cube face's middle: where the grid's place on the face is the same at any size)
  for (const b of [...both, both[0]]) {
    const grid = groundGrids(b, nb, 2)[0], mid = Math.floor(grid.n / 2) * grid.n + Math.floor(grid.n / 2);
    const p = [grid.pos[mid * 3], grid.pos[mid * 3 + 1], grid.pos[mid * 3 + 2]], r = v3.len(p);
    assert.ok(Math.abs(r - (b.R + relief(b, v3.norm(p)))) < 0.5, `${b.name}: its own ground (${r.toFixed(1)} against ${b.R.toFixed(1)})`);
  }
});

test('a sandbox flight\'s store reads the career and writes none of it', () => {
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  const p = newProfile(); p.credits = 1234; saveProfile(p, store);
  const ro = readOnlyStore(store), q = loadProfile(ro);
  assert.equal(q.credits, 1234, 'read through');
  q.credits = 1; saveProfile(q, ro); ro.removeItem('anything');
  assert.equal(loadProfile(store).credits, 1234, 'the career untouched');
});

test('the atlas counts earth-like worlds among its water', () => {
  const c = near.find((x) => getSystem(seed, x.id, data.space).bodies.some((b) => b.type === 'earth_like') && !getSystem(seed, x.id, data.space).bodies.some((b) => b.type === 'water_world'));
  assert.ok(c, 'a system with an earth-like world and no water world');
  assert.ok(bodiesOf(seed, c.id, data.space).water >= 1);
});

test('a water world is sea the whole way round: a ship coming down on it doesn\'t land', async () => {
  const { wetAt } = await import('../src/flight/world3d.js');
  const { makeCraft, flyStep, placeOnGround } = await import('../src/flight/craft.js');
  let sc = null, b = null;
  for (const c of near) { const sys = getSystem(seed, c.id, data.space); if (sys.bodies.some((x) => x.type === 'water_world')) { sc = systemScene(seed, c.id, data.space, 0); b = sc.bodies.find((x) => x.type === 'water_world'); if (b) break; } }
  assert.ok(b, 'a water world near');
  for (let k = 0; k < 30; k++) assert.ok(wetAt(b, v3.norm([Math.sin(k), Math.cos(k * 1.3), Math.sin(k * 0.7)])), 'wet everywhere');
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, b.id, [0, 0, 1], [1, 0, 0]);
  c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 0.05);
  for (let i = 0; i < 600 && c.mode !== 'landed'; i++) flyStep(sc, c, { pitch: 0, yaw: 0, roll: 0, up: -1, side: 0 }, 0.05);
  assert.notEqual(c.mode, 'landed');
});

test('every settlement stands on dry ground, its pads and apron too', async () => {
  const { basesIn } = await import('../src/space/ports.js');
  const { wetAt } = await import('../src/flight/world3d.js');
  let n = 0;
  for (const c of near) {
    if (!basesIn(seed, c.id, data.space).length) continue;
    const sc = systemScene(seed, c.id, data.space, 0);
    for (const base of sc.bases) { if (base.ocean) continue; /* (an ocean station stands on open sea: its deck is its ground) */ n++; const body = sc.byId[base.bodyId]; assert.ok(!wetAt(body, base.nb) && base.pads.every((p) => !wetAt(body, p.nb)), `${base.name} on dry ground`); }
    if (n > 400) break;
  }
  assert.ok(n > 50, `${n} settlements looked at`);
});

test('the Beetle\'s leftovers stay with their kit: a pallet\'s minerals never come home as lab samples, a part kept', async () => {
  const { takeLeft, putLeft, leftOf } = await import('../src/flight/beetle.js');
  let left = putLeft(undefined, 'cargo', 2);
  let [n, rest] = takeLeft(left, 'lab');
  assert.equal(n, 0, 'nothing for the lab');
  assert.deepEqual(rest, { cargo: 2 }, 'the pallet keeps its own');
  [n, rest] = takeLeft(rest, 'cargo');
  assert.equal(n, 2); assert.deepEqual(rest, {});
  left = putLeft(putLeft(rest, 'lab', 0.5), 'cargo', 1.25);
  assert.deepEqual(left, { lab: 0.5, cargo: 1.25 }, 'a part kept, by kit');
  assert.deepEqual(leftOf(3, 'lab'), { lab: 3 }, 'an old bare number: the fitted kit\'s');
});
