// Race smoke on the card (src/flight/race-smoke.js, FxList.smoke, racesession.js cues(), speedcues.js): a puff's life and growth, the cap, the back-to-front sort, the pixelated heat blur's strength
// rising with density, the sim's puffs reaching the card as smoke records, and puffs aging out. (The pixels: tools/gpu-parity.mjs fx fxSmoke*.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { SMOKE, KINDS, lifeOf, puffState, obscure, sortBack } from '../src/flight/race-smoke.js';
import { FxList, FX } from '../src/flight/gpu-fx.js';
import { drawSpeedCues } from '../src/flight/speedcues.js';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';

test('a puff lives a few seconds (dust longer than spray), grows as it ages, thins to nothing and comes up from nothing', () => {
  for (const kind of KINDS) {
    const [lo, hi] = SMOKE.life[kind];
    assert.equal(lifeOf(kind, 0), lo); assert.equal(lifeOf(kind, 1), hi); assert.ok(lo >= 0.9 && hi <= 4);
    const q = (age) => puffState({ age, sLife: hi, r0: 1, a0: 0.8, kind });
    assert.equal(q(0).dens, 0, 'it comes up from nothing');
    assert.ok(q(hi * 0.2).dens > q(hi * 0.6).dens && q(hi * 0.6).dens > q(hi * 0.95).dens, `${kind} thins`);
    assert.equal(q(hi).dens, 0, 'gone at its life');
    assert.ok(q(0.5).r > q(0.1).r && q(2).r > q(0.5).r && q(0).r === 1, `${kind} grows from its first radius`);
    assert.ok(q(1).r - q(0).r > q(2).r - q(1).r, 'it billows fast at first, slower after');
  }
  assert.ok(SMOKE.life.dust[1] > SMOKE.life.spray[1], 'water spray is shorter lived');
  assert.ok(puffState({ age: 0.2, sLife: 1.5, r0: 1, a0: 1, kind: 'exhaust' }).hot > puffState({ age: 0.2, sLife: 3, r0: 1, a0: 1, kind: 'dust' }).hot && puffState({ age: 0.2, sLife: 1.5, r0: 1, a0: 1, kind: 'spray' }).hot === 0, 'exhaust is hottest, spray cold');
});

test('the obscuring (the pixelated heat blur) strengthens with density: a bigger block, a bigger wobble, more of the picture behind; hotter shimmers more; none at nothing', () => {
  const a = obscure(0), b = obscure(0.3), c = obscure(0.9);
  assert.equal(a.block, 1); assert.equal(a.wobble, 0); assert.equal(a.share, 0);
  assert.ok(b.block > a.block && c.block > b.block && c.wobble > b.wobble && c.share > b.share && c.share <= 1);
  assert.ok(obscure(0.5, 1).wobble > obscure(0.5, 0).wobble, 'hot air shimmers more');
  assert.ok(obscure(0.5, 1).block > obscure(0.5, 0).block);
  assert.ok(c.block <= 1 + SMOKE.block * 1.5 + 1e-9);
});

test('the list takes smoke records, caps them, and the card gets them back to front, the nearest kept', () => {
  const L = new FxList(); L.begin({ p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, 320, 180, 222);
  const n = SMOKE.max + 300;
  for (let i = 0; i < n; i++) L.smoke([0, 0, ((i * 7919) % n) * 0.001 + 0.001], 1, [200, 200, 200], 0.5, 0.1, 0.2, 0, 0);
  assert.equal(L.ns, n); assert.ok(n < FX.smoke && !L.empty);
  const out = sortBack(L.S, L.ns, [0, 0, 1]);
  assert.equal(out.length / FX.floats, SMOKE.max, 'cut to the cap');
  let prev = Infinity;
  for (let i = 0; i < out.length; i += FX.floats) { assert.ok(out[i + 2] <= prev + 1e-3, 'far first'); prev = out[i + 2]; }
  assert.ok(out[out.length - FX.floats + 2] < out[2] && Math.min(...Array.from({ length: SMOKE.max }, (_, i) => out[i * FX.floats + 2])) < 1.5, 'the nearest were kept');
  assert.equal(out.byteLength, SMOKE.max * 48, '48 bytes a puff');
  L.clear(); assert.ok(L.empty);
  const big = new FxList(); big.begin({ p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, 320, 180, 222);
  for (let i = 0; i < FX.smoke + 5; i++) big.smoke([0, 0, 0.01], 1, [1, 1, 1], 0.5, 0, 0, 0, 0);
  assert.equal(big.ns, FX.smoke); assert.equal(big.dropped, 5);
});

test('a race sim makes smoke: dust, exhaust and rivals\' dust reach the card as records, old puffs age out, and the processor still gets its discs', () => {
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
  const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id);
  const m = board(scene, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
  const rs = new RaceSession({ scene, body, track: trackFromSpec(scene, m.track), name: 'You', rivals: 3, seed: 'smoke', level: 1, camLag: 0 });
  const GO = { throttle: 1, steer: 0, brake: 0, boost: false };
  for (let i = 0; i < 900 && rs.race.phase === 'grid'; i++) rs.step(1 / 60, GO);
  for (let i = 0; i < 240; i++) rs.step(1 / 60, GO);
  const v = rs.view(), C = v.speedCues;
  const sm = C.puffs.filter((p) => p.sm);
  assert.ok(sm.length > 20, `smoke puffs ${sm.length}`);
  assert.ok(sm.length <= SMOKE.simCap + 1);
  assert.ok(C.sun && C.sun.k > 0 && Math.abs(Math.hypot(...C.sun.dir) - 1) < 1e-6, 'the star\'s light on the puffs');
  assert.ok(sm.some((p) => p.sm.hot > 0.2 && p.sm.c[0] > p.sm.c[2] + 20), 'warm exhaust near the nozzle');
  const L = new FxList(); L.begin(v.cam, 320, 180, 222);
  const used = drawSpeedCues({ speedCues: C, cam: v.cam, post: { raceFx: true } }, { FX: L, R: { color: [], depth: [] }, W: 320, H: 180, FOCAL: 222, pack: null });
  assert.equal(L.ns, sm.length); assert.ok(used.puffs >= sm.length);
  // the records' densities and radii are the state's
  for (let i = 0; i < L.ns; i++) { assert.ok(L.S[i * 12 + 7] > 0 && L.S[i * 12 + 7] <= 1 && L.S[i * 12 + 3] > 0); }
  // they age out: the sim without throttle (and the craft stopped) leaves none after the longest life
  const alive = () => rs.puffs.length;
  const before = alive();
  for (const q of rs.puffs) q.age = 0;
  const racers = rs.race.racers; rs.race.racers = []; rs.out.dust = 0; // (nothing new made: only the sim's own aging and removal)
  for (let i = 0; i < Math.ceil((SMOKE.life.dust[1] + 0.5) * 60); i++) { rs.dust(1 / 60); rs.smokeEmit(1 / 60); }
  rs.race.racers = racers;
  assert.ok(before > 20 && alive() < 4, `puffs ${before} -> ${alive()}`);
});
