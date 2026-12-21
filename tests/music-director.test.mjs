// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The music director (src/audio/music-director.js): which track plays for which situation, the open-space rotation and
// its deep-space bias, the hold times that stop thrashing, and that combat and the station keep the old moods.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MusicDirector, TRACK, EXPLORE_POOL, DIRECTED_IDS, PLAY_S, rotationOrder, CROSSFADE_S, MIN_HOLD_S, MINE_ENTER_S, MINE_TAIL_S, SURFACE_ENTER_S, DEEP_KM, DEEP_ENTER_S,
} from '../src/audio/music-director.js';
import { DIRECTED_SCORES } from '../src/audio/flightsound.js';
import { TRACKS } from '../src/audio/levels.js';
import { ENTRIES } from '../src/dev/audio-catalog.js';

/** Run a director for `secs` seconds of a situation (a frame a tenth of a second); returns the last choice. */
const run = (d, secs, sit = {}) => { let c; for (let i = 0; i < Math.round(secs * 10); i++) c = d.step(0.1, { mood: 'explore', ...sit }); return c; };
const id = (c) => (c.kind === 'track' ? c.id : c.kind === 'mood' ? `mood:${c.mood}` : 'none');

test('the situation chooses the track: surface, mining, ring, open space', () => {
  assert.equal(id(run(new MusicDirector({ seed: 1 }), MIN_HOLD_S + SURFACE_ENTER_S + 1, { surface: true })), TRACK.planet);
  assert.equal(id(run(new MusicDirector({ seed: 1 }), MIN_HOLD_S + MINE_ENTER_S + 1, { mining: true })), TRACK.ore);
  assert.equal(id(run(new MusicDirector({ seed: 1 }), MIN_HOLD_S + MINE_ENTER_S + 1, { mining: true, ring: true })), TRACK.rings);
  assert.ok(EXPLORE_POOL.includes(id(run(new MusicDirector({ seed: 1 }), 1, { deep: 10 }))));
  assert.equal(TRACK.ore, 'improved-score-mining');
  assert.equal(TRACK.rings, 'score-mining-rings');
  assert.equal(TRACK.planet, 'score-planet');
});

test('the rotation visits Unbounded, Far Horizon and Cosmic Sirens, each for its time, in a seeded order', () => {
  assert.deepEqual([...EXPLORE_POOL].sort(), ['score-cosmic', 'score-horizon', 'sirens']);
  const orders = new Set();
  for (let seed = 1; seed <= 40; seed++) orders.add(rotationOrder(seed).join());
  assert.ok(orders.size >= 3, 'the seed changes the order');
  assert.equal(rotationOrder(7).join(), rotationOrder(7).join());
  const d = new MusicDirector({ seed: 5 }), want = rotationOrder(5), seen = [];
  for (let i = 0; i < 7; i++) {
    const c = run(d, 1, { deep: 10 }); seen.push(c.id);
    run(d, PLAY_S[c.id] - 1 + 0.2, { deep: 10 });
  }
  assert.deepEqual(seen.slice(0, 3), want);
  assert.deepEqual(seen.slice(3, 6), want, 'then round again');
  for (const [k, s] of Object.entries(PLAY_S)) assert.ok(s >= 180 && s <= 300, `${k}: ${s} s is one loop or 3 to 5 minutes`);
});

test('far from any body, or in gravitational cruise, Cosmic Sirens is favored: it comes every other time', () => {
  const d = new MusicDirector({ seed: 3 });
  const first = run(d, MIN_HOLD_S + DEEP_ENTER_S + 2, { deep: DEEP_KM * 2 });
  assert.equal(first.id, TRACK.sirens, 'deep, once confirmed: Sirens');
  const seq = [first.id];
  for (let i = 0; i < 5; i++) { run(d, PLAY_S[seq.at(-1)] + 1, { gravityDrive: true, deep: DEEP_KM * 2 }); seq.push(d.choice.id); }
  assert.deepEqual(seq.map((x) => x === TRACK.sirens), [true, false, true, false, true, false]);
  assert.notEqual(seq[1], seq[3], 'and the others take their turns');
  // a track playing in ordinary space gives way to Sirens once deep space holds (after the minimum hold)
  const e = new MusicDirector({ seed: 3 }), pick = run(e, MIN_HOLD_S + 1, { deep: 1000 });
  if (pick.id !== TRACK.sirens) assert.equal(run(e, DEEP_ENTER_S + 1, { deep: DEEP_KM * 3 }).id, TRACK.sirens);
  // passing a world in gravitational cruise for a moment is not deep space
  const f = new MusicDirector({ seed: 3 }), before = run(f, MIN_HOLD_S + 1, { deep: 1000 }).id;
  assert.equal(run(f, 3, { gravityDrive: true, deep: 1000 }).id, before);
});

test('brief changes do not flip tracks: a 2 s mining burst, a short hop out of the rover, a pulse of gravity drive', () => {
  const d = new MusicDirector({ seed: 2 }), base = run(d, MIN_HOLD_S + 2, { deep: 1000 });
  const changes = []; const watch = () => { if (id(d.choice) !== id(base)) changes.push(id(d.choice)); };
  for (let i = 0; i < 20; i++) { d.step(0.1, { mood: 'explore', mining: true, deep: 1000 }); watch(); }
  run(d, 10, { deep: 1000 }); watch();
  for (let i = 0; i < 10; i++) { d.step(0.1, { mood: 'explore', surface: true, deep: 1000 }); watch(); }
  run(d, 8, { deep: 1000 }); watch();
  assert.deepEqual(changes, [], 'none of those moved the music');
  // mining in bursts with gaps under a second is one run; a gap longer than the tail ends it
  const m = new MusicDirector({ seed: 2 }); run(m, MIN_HOLD_S + 1, { deep: 1000 });
  for (let i = 0; i < 60; i++) m.step(0.1, { mood: 'explore', mining: i % 10 < 8, deep: 1000 });
  assert.equal(m.choice.id, TRACK.ore);
  assert.equal(run(m, MINE_TAIL_S - 1, { deep: 1000 }).id, TRACK.ore, 'held after the laser stops');
  assert.ok(EXPLORE_POOL.includes(run(m, 6 + MIN_HOLD_S, { deep: 1000 }).id), 'then back to the rotation');
  // no track is replaced inside the minimum hold, whatever flips
  const h = new MusicDirector({ seed: 4 }); run(h, 1, { surface: true });
  run(h, SURFACE_ENTER_S + 1, { surface: true });
  const t0 = h.t, at = h.since;
  for (let i = 0; i < 100; i++) { h.step(0.1, { mood: 'explore', mining: i % 2 === 0 }); if (h.since !== at) assert.ok(h.t - at >= MIN_HOLD_S, `switched at ${h.t - at} s`); }
  assert.ok(h.t > t0);
});

test('combat and the station keep the generative moods, cutting in at once; a site\'s silence stays silent', () => {
  const d = new MusicDirector({ seed: 1 });
  assert.ok(EXPLORE_POOL.includes(run(d, 1, {}).id));
  assert.deepEqual(id(run(d, 0.2, { mood: 'combat', mining: true, surface: true })), 'mood:combat');
  assert.equal(id(run(d, 0.2, { mood: 'station', ring: true })), 'mood:station', 'a fight to a station: at once');
  assert.equal(id(run(d, 0.2, { mood: 'combat' })), 'mood:combat');
  assert.equal(id(run(d, 0.2, { mood: null })), 'none');
  const e = new MusicDirector({ seed: 1 });
  assert.equal(id(run(e, 0.2, { mood: 'combat', deep: 1e7, gravityDrive: true })), 'mood:combat', 'combat beats deep space');
  // after a fight the rotation goes on, not before the combat has held its time
  assert.equal(id(run(e, MIN_HOLD_S - 1, {})), 'mood:combat');
  assert.ok(EXPLORE_POOL.includes(run(e, 3, {}).id));
  // docked: the station mood however long, never a track
  const s = new MusicDirector({ seed: 1 }); assert.equal(id(run(s, 600, { mood: 'station' })), 'mood:station');
});

test('the improved Unbounded is not used, and every chosen id has a level entry and a score class', () => {
  assert.ok(!DIRECTED_IDS.includes('improved-score-cosmic'));
  assert.ok(!Object.keys(DIRECTED_SCORES).includes('improved-score-cosmic'));
  assert.ok(!readFileSync(new URL('../src/audio/flightsound.js', import.meta.url), 'utf8').includes('cosmic-v2'));
  assert.deepEqual(Object.keys(DIRECTED_SCORES).sort(), [...DIRECTED_IDS].sort());
  for (const k of DIRECTED_IDS) {
    assert.ok(TRACKS[k] && TRACKS[k].gain > 0, `${k} has a TRACKS level`);
    assert.equal(typeof DIRECTED_SCORES[k], 'function', `${k} has a score class`);
    assert.equal(typeof DIRECTED_SCORES[k].prototype.setActive, 'function');
    assert.ok(ENTRIES.find((e) => e.id === k), `${k} is on the audio test page`);
  }
  for (const m of ['mood-explore', 'mood-combat', 'mood-station']) assert.ok(TRACKS[m]);
  assert.ok(CROSSFADE_S >= 2 && CROSSFADE_S <= 4);
});

test('the audio test page says where each of the six plays now', () => {
  for (const k of DIRECTED_IDS) {
    const e = ENTRIES.find((x) => x.id === k);
    assert.ok(/^In the game/.test(e.use), `${k}: ${e.use.slice(0, 40)}`);
  }
});
