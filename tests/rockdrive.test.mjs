// Rocks as terrain for the rover (src/flight/rockdrive.js, craft.js drive): by their size a pebble is a tick, a medium rock is climbed by the one
// wheel and costs speed with the speed, a large boulder is a wall (head-on it stops with damage, at a slant it glances off) unless its face is shallow
// enough to crawl up; and a ship won't settle with a boulder under its belly. The rocks are the real ones (rocks.js), found on a world as the game finds them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, solid, atLatLon, rockTop } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround, settleOn, bellyRoom, SLOPE_MAX } from '../src/flight/craft.js';
import { rockOf } from '../src/flight/rocks.js';
import { ROCK, rockBlock, rockGlance, rockMeters } from '../src/flight/rockdrive.js';
import { damageFor } from '../src/flight/career.js';
import { hash } from '../src/render/gfx.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const world = () => { const s = fresh('rockdrive'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0); return { sc, b: sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type === 'rocky') || sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type !== 'water_world') }; };

/** The rocks of one layer on a stretch of the world: { rk, la, lo, kind }, those with nothing else above a pebble (15 cm) within `radius` m, found as render.js finds them. */
function rocksOf(b, kind, want, n = 6, radius = -1, other = 0.00015) {
  const seed = b.seed || 1, R0 = b.R, cell = kind === 'boulder' ? 40 : 7, dth = cell / 1000 / R0, off = kind === 'boulder' ? 0 : 977, dens = (kind === 'boulder' ? 0.32 : 0.45) * ({ rocky: 1, high_metal: 1, metal_rich: 1.1, icy: 0.6, ammonia: 0.5, earth_like: 0.35 }[b.b.type] ?? 0.7);
  const out = [], lat0 = 0.2;
  for (let i = Math.floor(lat0 / dth); i < Math.floor(lat0 / dth) + 4000 && out.length < n; i++) {
    const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth));
    for (let j = Math.floor(1.1 / dph); j < Math.floor(1.1 / dph) + 60 && out.length < n; j++) {
      if (hash(i, j, seed + off) >= dens) continue;
      const rk = rockOf(kind, i, j, seed), la = (i + hash(i, j, seed + 11)) * dth, lo = (j + hash(i, j, seed + 12)) * dph;
      if (!want(rk)) continue;
      if (clear(b, la, lo, rk, radius, other)) out.push({ rk, la, lo, kind });
    }
  }
  return out;
}
const at = (b, la, lo, east, north) => atLatLon(b, la + north / (b.R * 1000), lo + east / (b.R * 1000 * Math.cos(la)));
/** Nothing above `other` (km) within `radius` m of it (but itself), or, with a lane (a negative radius), along the lane a run from the east takes (x from -11 to 16 m, 4 m either side of it): a run at it meets it alone. */
function clear(b, la, lo, rk, radius, other) {
  const lane = radius < 0, X = lane ? [-11, 16] : [-radius, radius], Y = lane ? 4 : radius;
  for (let x = X[0]; x <= X[1]; x += 0.6) for (let y = -Y; y <= Y; y += 0.6) {
    if (Math.hypot(x, y) < rk.reach + 0.8) continue;
    if (rockTop(b, at(b, la, lo, x, y)) > other) return false;
  }
  return true;
}
/**
 * The rover driven at a rock: it starts `from` m off the rock's crown in the direction `bearing` (rad from east toward north) from it,
 * heading at it, its starboard track on the crown's line if aim is 1 (its middle, if 0), at v m/s, no throttle and the assist holding what
 * speed it has. Runs 40 m or 4 s at most. Returns what it did: the speed over time, the heights its wheels were lifted to, the pitch and roll, ...
 */
function run(b, sc, rock, { v, bearing = 0, aim = 1, from = 12, seconds = 4, noRocks = false } = {}) {
  const { rk, la, lo } = rock, top = rk.verts[2 * rk.N];
  const ll = (e, n) => at(b, la, lo, top[0] + e, top[1] + n);
  const dx = Math.cos(bearing), dy = Math.sin(bearing), off = aim ? 1.688 : 0; // (the starboard track: the Trailglass Beetle model's own half track, 1.688 m (BEETLE_SCALE is 1 now, src/flight/beetle-scale.js); it was the old design's 1.62 m times 0.65)
  // (the start: `from` m out along the bearing, off to the side so that a wheel's line goes over the crown; the rover heads back along the bearing)
  const start = ll(dx * from - dy * off, dy * from + dx * off);
  const east = v3.norm(v3.cross(b.basis[2], start)), north = v3.cross(start, east), toward = v3.add(v3.mul(east, -dx), v3.mul(north, -dy));
  b.noRocks = noRocks;
  const r = makeCraft('rover', [0, 0, 0]);
  placeOnGround(sc, r, b.id, start, toward);
  r.assist = true; r.throttle = 0; r.speedRover = v / 1000;
  const log = { v: [], pitch: [], roll: [], hop: 0, impact: 0, jolt: 0, hit: 0, eMax: 0, travelled: 0, r, start };
  const p0 = r.p.slice();
  for (let t = 0, k = 0; t < seconds; t += 1 / 60, k++) {
    flyStep(sc, r, { ...I }, 1 / 60);
    log.v.push(Math.abs(r.speedRover) * 1000);
    const n = v3.norm(r.p);
    log.pitch.push(Math.asin(Math.max(-1, Math.min(1, v3.dot(r.f, n)))) * 180 / Math.PI); log.roll.push(Math.asin(Math.max(-1, Math.min(1, v3.dot(r.r, n)))) * 180 / Math.PI);
    log.hop = Math.max(log.hop, r.hop || 0); log.impact = Math.max(log.impact, r.impact || 0); log.jolt = Math.max(log.jolt, r.rockJolt || 0); log.hit = Math.max(log.hit, r.rockHit || 0);
    r.impact = 0; r.rockJolt = 0; r.rockHit = 0; // (the pilot takes them each frame)
    if (r.rockE) log.eMax = Math.max(log.eMax, ...r.rockE);
    log.travelled = v3.len(v3.sub(r.p, p0)) * 1000;
    if (log.travelled > from + 10) break;
  }
  b.noRocks = false;
  return log;
}
const swing = (a) => Math.max(...a) - Math.min(...a);

test('a pebble barely changes the rover\'s speed: a tick in the wheels, no wear', () => {
  const { sc, b } = world(), pebbles = rocksOf(b, 'stone', (rk) => rk.peak < 0.15 && rk.peak > 0.08, 3);
  assert.ok(pebbles.length >= 2, `${pebbles.length} pebbles found`);
  for (const p of pebbles) {
    const a = run(b, sc, p, { v: 14 }), flat = run(b, sc, p, { v: 14, noRocks: true });
    assert.ok(a.eMax > 0 && a.eMax < 0.3, `a wheel met it (${a.eMax.toFixed(2)} m)`);
    const loss = (flat.v.at(-1) - a.v.at(-1)) / 14;
    assert.ok(loss >= 0 && loss < 0.03, `lost ${(loss * 100).toFixed(2)}% of its speed`);
    assert.equal(damageFor(a.impact, true), 0, 'no hull wear');
    assert.ok(a.jolt < 0.35, `a small jolt (${a.jolt.toFixed(2)})`);
    assert.equal(a.hit, 0);
  }
});

test('a medium rock: the wheel that meets it climbs it, the hull pitches and rolls, and the speed lost grows with the speed', () => {
  const { sc, b } = world(), meds = rocksOf(b, 'stone', (rk) => rk.peak > 0.4 && rk.peak < 0.62, 3);
  assert.ok(meds.length >= 2, `${meds.length} medium rocks found`);
  for (const m of meds) {
    const slow = run(b, sc, m, { v: 5 }), fast = run(b, sc, m, { v: 10 }), flat = run(b, sc, m, { v: 10, noRocks: true }); // (below the speed that throws it up: that is the next test)
    assert.ok(fast.eMax > 0.3, `its wheel climbed ${fast.eMax.toFixed(2)} m`);
    // (against the same run with no rocks: how much more it pitched and rolled)
    assert.ok(swing(fast.pitch) - swing(flat.pitch) > 0.6 || swing(fast.roll) - swing(flat.roll) > 0.6, `pitch ${swing(fast.pitch).toFixed(2)} (${swing(flat.pitch).toFixed(2)} flat), roll ${swing(fast.roll).toFixed(2)} (${swing(flat.roll).toFixed(2)})`);
    const lossS = 5 - slow.v.at(-1), lossF = 10 - fast.v.at(-1);
    assert.ok(lossS > 0.2 && lossF > 0.6 * lossS * 2, `it costs speed: ${lossS.toFixed(2)} m/s at 5, ${lossF.toFixed(2)} at 10`);
    assert.ok(Math.abs(lossF / 10 - lossS / 5) < 0.4 * (lossF / 10), `in proportion to the speed: ${(100 * lossS / 5).toFixed(1)}% at 5, ${(100 * lossF / 10).toFixed(1)}% at 10`);
    assert.ok(fast.jolt > 0.3 && fast.jolt > slow.jolt, `a bump: ${slow.jolt.toFixed(2)} slow, ${fast.jolt.toFixed(2)} fast`);
  }
  // a pebble's cost is a fraction of it
  const peb = rocksOf(b, 'stone', (rk) => rk.peak < 0.15 && rk.peak > 0.08, 1)[0], pl = 10 - run(b, sc, peb, { v: 10 }).v.at(-1);
  assert.ok(pl < 0.25 * (10 - run(b, sc, meds[0], { v: 10 }).v.at(-1)), 'a pebble costs much less than a medium rock');
});

test('hit fast, a medium rock throws the rover up and wears the hull a little', () => {
  const { sc, b } = world(), meds = rocksOf(b, 'stone', (rk) => rk.peak > 0.45, 4).concat(rocksOf(b, 'boulder', (rk) => rk.peak > 0.6 && rk.peak < 0.9, 2));
  let air = 0, worn = 0;
  for (const m of meds) { const f = run(b, sc, m, { v: 27, aim: 1, seconds: 3 }); if (f.hop > 0.03) air++; if (damageFor(f.impact, true) > 0) worn++; assert.ok(damageFor(f.impact, true) < 0.05, 'a little'); }
  assert.ok(air >= 2 && worn >= 2, `${air} airborne, ${worn} worn of ${meds.length}`);
  // slow, no wear
  for (const m of meds) assert.equal(damageFor(run(b, sc, m, { v: 5, aim: 0 }).impact, true), 0);
});

test('a large boulder is a wall: head-on it stops the rover with damage by the speed; a shallow face is crawled up, a steep one is not', () => {
  const { sc, b } = world(), big = rocksOf(b, 'boulder', (rk) => rk.peak > 2.5, 8, 26, 0.0007);
  assert.ok(big.length >= 4, `${big.length} big boulders`);
  const stopped = [], climbed = [];
  for (const m of big) for (let k = 0; k < 8; k++) {
    const f = run(b, sc, m, { v: 18, bearing: (k * Math.PI) / 4, aim: 0, from: 20, seconds: 5 });
    (f.eMax > ROCK.clear ? climbed : stopped).push({ f, m, k });
  }
  assert.ok(stopped.length >= 4, `${stopped.length} runs stopped by a face`);
  assert.ok(climbed.length >= 2, `${climbed.length} runs climbed a face`);
  for (const { f } of stopped) {
    assert.ok(f.v.at(-1) < 3, `stopped (or bounced a little back): ${f.v.at(-1).toFixed(2)} m/s at the end`);
    assert.ok(f.impact > 8 && damageFor(f.impact, true) > 0, `damage: impact ${f.impact.toFixed(1)} m/s`);
    assert.ok(f.hit > 0.3, 'a hard knock to feel');
    assert.ok(f.eMax < ROCK.clear + 0.5, 'it never got up the face');
  }
  for (const { f } of climbed) {
    assert.ok(f.eMax > ROCK.clear, 'up on it');
    assert.ok(Math.max(...f.v.slice(f.v.findIndex((_, i) => i > 5 && f.r) )) <= 18.1, 'never faster than it came');
  }
  // the slower, the less it hurts
  const m = stopped[0].m, k = stopped[0].k, slow = run(b, sc, m, { v: 6, bearing: (k * Math.PI) / 4, aim: 0, from: 20, seconds: 5 });
  assert.ok(slow.impact < stopped[0].f.impact * 0.5 && damageFor(slow.impact, true) <= damageFor(stopped[0].f.impact, true), 'damage scales with the speed');
});

test('a slanting hit glances off: the speed it had along the face is kept, the nose turns along it', () => {
  // (the response alone: a face rising ahead and to starboard)
  const head = rockGlance(0.02, 1, { hf: 1, hs: 0 }), slant = rockGlance(0.02, 1, { hf: 0.5, hs: 1 }), graze = rockGlance(0.02, 1, { hf: 0.05, hs: 1 });
  assert.ok(head.speed < 0.003 && head.cos > 0.99 && head.impact > 19, 'head on: stopped (and a little bounce), all the speed into it');
  assert.ok(slant.speed > 0.005 && slant.speed < 0.02 && Math.abs(slant.yaw) > 0.2 && slant.impact < head.impact * 0.5, 'a slant: carried along the face, turned');
  assert.ok(graze.speed > 0.01 && graze.impact < 2, 'a graze hardly slows');
  assert.ok(slant.yaw < 0, 'the face rises to starboard: the nose turns to port, along it');
  const back = rockGlance(-0.02, -1, { hf: -1, hs: 0 });
  assert.ok(Math.abs(back.speed) < 0.003 && back.impact > 19, 'astern into a face too');
});

test('rockBlock reads the face: the same height is a wall where it\'s steep, a ramp where it\'s shallow', () => {
  const c = makeCraft('rover', [0, 0, 1000.0013], [1, 0, 0], [0, 0, 1], { kind: 'spin', id: 'w' });
  const lead = 2.22 + ROCK.wheel;
  // (a rock on a flat world: height by distance ahead of the nose in x)
  const mk = (f) => (n) => f(n[0] * 1e6); // (m ahead of the rover along the world's x)
  const ramp = (slope) => mk((x) => Math.max(0, (x - (lead - 3)) * slope));
  assert.equal(rockBlock(c, 1, ramp(0.4), SLOPE_MAX * Math.PI / 180), null, 'a 22° ramp: climbed');
  assert.ok(rockBlock(c, 1, ramp(3), SLOPE_MAX * Math.PI / 180), 'a 72° face: a wall');
  assert.ok(rockBlock(c, 1, ramp(1.5), SLOPE_MAX * Math.PI / 180), 'a 56° face: a wall');
});

test('the same run twice gives the same rover: the rocks are the seed\'s', () => {
  const { sc, b } = world(), m = rocksOf(b, 'stone', (rk) => rk.peak > 0.4, 1)[0], k = rocksOf(b, 'boulder', (rk) => rk.peak > 2.5, 1, 26, 0.0007)[0];
  for (const rock of [m, k]) {
    const a = run(b, sc, rock, { v: 16 }), c = run(b, sc, rock, { v: 16 });
    assert.deepEqual(a.v, c.v); assert.deepEqual(a.pitch, c.pitch); assert.deepEqual(a.r.p, c.r.p); assert.equal(a.impact, c.impact);
  }
});

test('a ship will not settle with a boulder under its belly, but a pebble there is nothing', () => {
  const R = 1000, body = { R, g: 9.8 }, mk = (kind) => { const c = makeCraft(kind, [0, 0, 0]); c.p = [0, 0, R + c.spec.clear]; c.f = [1, 0, 0]; c.r = [0, 1, 0]; c.u = [0, 0, 1]; return c; };
  const bump = (h, w) => (n) => h / 1000 * Math.exp(-((n[0] * R * 1000) ** 2 + (n[1] * R * 1000) ** 2) / (2 * w * w)); // (a lump under the middle, h m high, w m wide)
  for (const kind of ['ship', 'skiff']) {
    const c = mk(kind), room = bellyRoom(c);
    const flat = settleOn(body, c, () => 0), pebble = settleOn(body, c, bump(room * 0.3, room)), boulder = settleOn(body, c, bump(room * 3, room * 1.5));
    assert.ok(flat.ok && !flat.rock, `${kind}: flat ground`);
    assert.ok(pebble.ok, `${kind}: a pebble under it (${(room * 0.3).toFixed(2)} m)`);
    assert.ok(!boulder.ok && boulder.rock > room, `${kind}: a boulder under it (${(room * 3).toFixed(1)} m of it, the belly clears ${room.toFixed(1)} m)`);
    assert.ok(boulder.slope < boulder.max, 'level, yet no landing: the rock is the reason');
  }
});
