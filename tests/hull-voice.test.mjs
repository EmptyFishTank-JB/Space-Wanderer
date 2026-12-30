// The hull's voice under pressure (src/audio/hull-voice.js): how often it creaks, groans, pops and ticks by depth and pressure, held while the Redline Burn is lit, the
// same at any frame rate; and the sounds it asks for exist, their pitch kept finite by the audio guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HULL, SLOT_S, creakRate, groanRate, popRate, pitchOf, newHullVoice, hullVoiceStep } from '../src/audio/hull-voice.js';
import { oneShotOpts } from '../src/audio/guard.js';
import { EFFECTS } from '../src/ui/haptics.js';
import { thermoAt, weatherOf, cloudBands } from '../src/flight/atmosphere.js';
import { PA_PER_BAR } from '../src/flight/atmosphere.js';
import fs from 'node:fs';

/** Hold a pressure (bar, or a function of t) for `secs` at fps; counts of each sound. */
function run(bar, { rated = 8, secs = 600, fps = 60, burn = false, seed = 7, t0 = 100 } = {}) {
  const V = newHullVoice(seed), n = { hullCreak: 0, hullGroan: 0, hullPop: 0, hullTick: 0 }, evs = [];
  for (let i = 0; i <= secs * fps; i++) {
    const t = t0 + i / fps, b = typeof bar === 'function' ? bar(t - t0) : bar;
    for (const e of hullVoiceStep(V, { t, bar: b, rated, burn })) { n[e.name]++; evs.push({ t, ...e }); }
  }
  return { n, evs };
}

test('the rates: rare and quiet up high, frequent and heavy deep, deeper-pitched toward and past the rating', () => {
  assert.equal(creakRate(0.01), 0, 'nothing in the thin air');
  assert.ok(creakRate(0.05) < 1 / 60, `upper air: a creak every minute or more (${(1 / creakRate(0.05)).toFixed(0)} s)`);
  assert.ok(1 / creakRate(1) > 2 && 1 / creakRate(1) < 6, `at the rating every few seconds (${(1 / creakRate(1)).toFixed(1)} s)`);
  assert.equal(groanRate(0.3), 0, 'no groans in the upper half');
  assert.ok(groanRate(1) > 0.1 && groanRate(1.3) === HULL.GROAN_MAX);
  for (let f = 0; f < 1.5; f += 0.05) { assert.ok(creakRate(f + 0.05) >= creakRate(f)); assert.ok(groanRate(f + 0.05) >= groanRate(f)); assert.ok(pitchOf(f + 0.05) <= pitchOf(f)); }
  assert.ok(pitchOf(0) > 1.1 && pitchOf(1.2) < 0.75);
  assert.equal(popRate(0.0005, 0.5), 0, 'a slow descent: no pops');
  assert.ok(popRate(0.002, 0.5) > popRate(0.0015, 0.5) && popRate(1, 1) === HULL.POP_MAX);
});

test('counted over ten minutes held at each pressure: as the rates say, and the groans only deep', () => {
  const at = (f) => run(8 * f).n;
  const high = at(0.06), mid = at(0.5), rated = at(1), past = at(1.25);
  assert.ok(high.hullCreak <= 15 && high.hullGroan === 0, `upper air: ${JSON.stringify(high)}`);
  assert.ok(rated.hullCreak > 3 * mid.hullCreak && rated.hullGroan > 30, `at the rating: ${JSON.stringify(rated)} (half: ${JSON.stringify(mid)})`);
  assert.ok(past.hullGroan > rated.hullGroan && past.hullCreak >= rated.hullCreak * 0.9, JSON.stringify(past));
  // (each within a third of its expected count, the creaks taking the slots the groans leave)
  const want = 600 * groanRate(1);
  assert.ok(Math.abs(rated.hullGroan - want) < want / 3, `${rated.hullGroan} groans against ${want.toFixed(0)}`);
  assert.equal(high.hullPop + mid.hullPop + rated.hullPop + high.hullTick, 0, 'no pops or ticks held level');
});

test('a fast descent pops, more the faster; leveling off after it, the hull settles in a few ticks', () => {
  // (down a giant from 2 to 6 bar: in 40 s (0.0125 of the rating a second), then in 200 s, then held)
  const fast = run((t) => (t < 40 ? 2 + 0.1 * t : 6), { secs: 60 }), slow = run((t) => (t < 200 ? 2 + 0.02 * t : 6), { secs: 220 });
  assert.ok(fast.n.hullPop >= 5, `fast: ${JSON.stringify(fast.n)}`);
  assert.ok(slow.n.hullPop / 200 < fast.n.hullPop / 40, `slow: ${JSON.stringify(slow.n)} (a second: ${(slow.n.hullPop / 200).toFixed(2)} against ${(fast.n.hullPop / 40).toFixed(2)})`);
  assert.ok(fast.evs.filter((e) => e.name === 'hullPop').every((e) => e.t < 100 + 42.5), 'the pops while it climbs (and the second after: the climb is smoothed over half a second)');
  const ticks = fast.evs.filter((e) => e.name === 'hullTick');
  assert.ok(ticks.length >= 2 && ticks.length <= 6, `${ticks.length} ticks`);
  assert.ok(ticks.every((e) => e.t > 140 && e.t < 147), 'once level, within a few seconds');
  // (climbing back up: no pops, the pressure falling)
  assert.equal(run((t) => 6 - 0.1 * Math.min(t, 40), { secs: 60 }).n.hullPop, 0);
});

test('held while the burn is lit; and for a moment after the burn\'s own hull sound', () => {
  const lit = run(8 * 1.1, { burn: true, secs: 120 }).n;
  assert.deepEqual(lit, { hullCreak: 0, hullGroan: 0, hullPop: 0, hullTick: 0 });
  const V = newHullVoice(3);
  let heard = 0;
  for (let i = 0; i <= 60 * 60; i++) { const t = 50 + i / 60; heard += hullVoiceStep(V, { t, bar: 9, rated: 8, redline: i % 120 === 0 }).length; }
  assert.equal(heard, 0, 'the burn\'s creak every 2 s keeps it quiet');
});

test('the same at any frame rate and seeded by time: not a loop', () => {
  const a = run(8, { secs: 300, fps: 30 }).evs.map((e) => `${e.name}@${Math.floor(e.t / SLOT_S)}`), b = run(8, { secs: 300, fps: 144 }).evs.map((e) => `${e.name}@${Math.floor(e.t / SLOT_S)}`);
  assert.deepEqual(a, b);
  const gaps = run(8, { secs: 600 }).evs.filter((e) => e.name === 'hullCreak').map((e, i, A) => (i ? e.t - A[i - 1].t : null)).slice(1);
  assert.ok(new Set(gaps.map((g) => g.toFixed(2))).size > gaps.length * 0.6, 'the gaps vary');
  assert.notDeepEqual(run(8, { secs: 120, seed: 1 }).evs.map((e) => e.t), run(8, { secs: 120, seed: 2 }).evs.map((e) => e.t), 'two hulls apart');
  // (a broken pressure: nothing, no throw)
  assert.deepEqual(hullVoiceStep(newHullVoice(), { t: 1, bar: NaN, rated: 8 }), []);
});

test('down the ice giant beside Mavis 1102 with an 8 bar hull: quiet near the cloud tops, groaning at the water deck', async () => {
  const { lookOfAny } = await import('../src/render/looks.js').catch(() => ({}));
  const W = (lookOfAny && lookOfAny({ look: 'mavis_ice' }) || {}).weather || weatherOf({ id: 'x', type: 'ice_giant', seed: 1 }), g = 4.98, B = cloudBands(W, g);
  const bar = (h) => thermoAt(W, g, h).pressurePa / PA_PER_BAR;
  const tops = run(bar(B.deck.mid + B.deck.up)).n, water = run(bar(B.water.mid)).n;
  assert.ok(tops.hullCreak + tops.hullGroan < water.hullCreak + water.hullGroan, `${JSON.stringify(tops)} at ${bar(B.deck.mid + B.deck.up).toFixed(2)} bar; ${JSON.stringify(water)} at ${bar(B.water.mid).toFixed(1)} bar`);
});

test('the sounds and the rumble exist; the pitch kept finite; Redline\'s calls unchanged', () => {
  const src = fs.readFileSync(new URL('../src/audio/flightsound.js', import.meta.url), 'utf8');
  for (const n of ['hullCreak', 'hullGroan', 'hullPop', 'hullTick']) assert.ok(src.includes(`case '${n}':`), n);
  assert.equal(oneShotOpts({ pitch: NaN }).pitch, 1);
  assert.equal(oneShotOpts({ pitch: 99 }).pitch, 4);
  assert.equal('pitch' in oneShotOpts({ k: 1 }), false, 'no pitch asked, none added (the burn\'s sounds as they were)');
  assert.equal(EFFECTS.hullGroan.kind, 'shot');
  assert.ok(EFFECTS.hullGroan.low > EFFECTS.hullGroan.high, 'a low swell');
});
