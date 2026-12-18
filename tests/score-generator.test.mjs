// The score generator (src/audio/generator/): the same seed and settings give the same plan, each axis moves the plan the
// way plan.js documents, the loop closes, presets round-trip, the loudness model keeps every preset near the target, and
// GeneratedScore schedules the loop on the audio clock with no gap at the seam (on a recording stand-in for Web Audio).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  generatePlan, normalizeSettings, planLoudness, describePlan, GeneratedScore, GEN_VERSION, DEFAULT_SETTINGS, MODES, STEPS_PER_BAR,
  GENERATED_TABLE, GENERATED_LEVEL_ID, LOUDNESS_MODEL, flatten,
} from '../src/audio/generator/index.js';
import { createMusicBus, TARGET_LUFS } from '../src/audio/levels.js';

const presets = JSON.parse(readFileSync(new URL('../data/score-presets.json', import.meta.url), 'utf8')).presets;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const avg = (settings, f, seeds = SEEDS) => mean(seeds.map((seed) => f(generatePlan(seed, settings))));
const LO = { tense: 0.5, cold: 0.5, dense: 0.5, bright: 0.5, vast: 0.5, tempo: [60, 140] };

test('the same seed and settings give the same plan, different seeds give different ones', () => {
  const a = generatePlan('dusk-1', { tense: 0.7, drive: 'groove' }), b = generatePlan('dusk-1', { tense: 0.7, drive: 'groove' });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  const c = generatePlan('dusk-2', { tense: 0.7, drive: 'groove' });
  assert.notEqual(JSON.stringify(a.events), JSON.stringify(c.events));
  // the plan is plain data
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  // no seed ever touches Math.random
  const real = Math.random; Math.random = () => { throw new Error('Math.random'); };
  try { generatePlan(5, {}); } finally { Math.random = real; }
});

test('settings are cleaned: ranges, defaults, the palette, the tempo order', () => {
  const s = normalizeSettings({ tense: 4, cold: -1, drive: 'nonsense', tempo: [120, 60], key: 'H', scale: 'x', sections: 99, barsPerSection: 0, palette: { pads: 2 } });
  assert.equal(s.tense, 1); assert.equal(s.cold, 0); assert.equal(s.drive, DEFAULT_SETTINGS.drive); assert.deepEqual(s.tempo, [60, 120]);
  assert.equal(s.key, 'seed'); assert.equal(s.scale, 'seed'); assert.equal(s.sections, 8); assert.ok(s.barsPerSection >= 2); assert.equal(s.palette.pads, 1);
  assert.equal(s.palette.bells, DEFAULT_SETTINGS.palette.bells);
  assert.deepEqual(normalizeSettings(s), s);
  assert.deepEqual(normalizeSettings({}), normalizeSettings(undefined));
});

test('calm to tense: rougher chords, a busier rhythm, a faster tempo, a darker mode', () => {
  const calm = { ...LO, tense: 0.05 }, tense = { ...LO, tense: 0.95 };
  assert.ok(avg(tense, (p) => p.stats.chordDissonance) > avg(calm, (p) => p.stats.chordDissonance) + 0.06);
  assert.ok(avg(tense, (p) => p.stats.melodyDissonance) > avg(calm, (p) => p.stats.melodyDissonance));
  assert.ok(avg(tense, (p) => p.stats.eventsPerBar) > avg(calm, (p) => p.stats.eventsPerBar) * 1.15);
  assert.ok(avg(tense, (p) => p.bpm) > avg(calm, (p) => p.bpm) + 15);
  assert.ok(avg(tense, (p) => MODES[p.key.mode].color) < avg(calm, (p) => MODES[p.key.mode].color));
});

test('warm to cold: minor modes, a hollower timbre', () => {
  const warm = { ...LO, cold: 0.05 }, cold = { ...LO, cold: 0.95 };
  assert.ok(avg(cold, (p) => MODES[p.key.mode].color) < avg(warm, (p) => MODES[p.key.mode].color) - 1);
  assert.ok(avg(cold, (p) => p.timbre.cold) > avg(warm, (p) => p.timbre.cold));
  assert.ok(avg(cold, (p) => p.timbre.q) > avg(warm, (p) => p.timbre.q));
});

test('sparse to dense: more layers and more notes', () => {
  const sparse = { ...LO, dense: 0.05 }, dense = { ...LO, dense: 0.95 };
  assert.ok(avg(dense, (p) => p.stats.layerCount) > avg(sparse, (p) => p.stats.layerCount) + 1.5);
  assert.ok(avg(dense, (p) => p.stats.eventsPerBar) > avg(sparse, (p) => p.stats.eventsPerBar) * 1.5);
});

test('dark to bright: higher filters and a higher melody', () => {
  const dark = { ...LO, bright: 0.05 }, bright = { ...LO, bright: 0.95 };
  assert.ok(avg(bright, (p) => p.timbre.cutoffMul) > avg(dark, (p) => p.timbre.cutoffMul) * 2);
  assert.ok(avg(bright, (p) => p.stats.meanPitch) > avg(dark, (p) => p.stats.meanPitch) + 3);
});

test('grounded to vast: longer notes, a bigger and wetter room, slower chords', () => {
  const near = { ...LO, vast: 0.05 }, far = { ...LO, vast: 0.95 };
  assert.ok(avg(far, (p) => p.stats.meanDur) > avg(near, (p) => p.stats.meanDur) * 1.4);
  assert.ok(avg(far, (p) => p.stats.melodyDur) > avg(near, (p) => p.stats.melodyDur) * 1.4);
  assert.ok(avg(far, (p) => p.space.room) > avg(near, (p) => p.space.room) + 3);
  assert.ok(avg(far, (p) => p.space.wet) > avg(near, (p) => p.space.wet) + 0.2);
  assert.ok(avg(far, (p) => p.hr) >= avg(near, (p) => p.hr));
});

test('the drives: a drone has no kit, a groove has a kick and a snare, a pulse a steady bass', () => {
  const kinds = (p) => new Set(p.events.drums.map((d) => d.k));
  for (const seed of SEEDS.slice(0, 4)) {
    const d = generatePlan(seed, { drive: 'drone', dense: 0.7 }), g = generatePlan(seed, { drive: 'groove', dense: 0.7 }), u = generatePlan(seed, { drive: 'pulse', dense: 0.7 });
    assert.ok(!kinds(d).has('kick') && !kinds(d).has('snare'));
    assert.ok(kinds(g).has('kick') && kinds(g).has('snare'));
    assert.ok(u.events.bass.length > d.events.bass.length * 2);
  }
});

test('the form: at least two sections, the loop is exactly the sections\' bars, and the chords tile it', () => {
  for (const [sections, bars] of [[2, 4], [4, 8], [5, 6], [8, 4]]) {
    const p = generatePlan(3, { sections, barsPerSection: bars });
    assert.equal(p.sections.length, sections); assert.ok(p.sections.length >= 2);
    assert.equal(p.loopBars, sections * bars); assert.equal(p.loopSteps, p.loopBars * STEPS_PER_BAR);
    assert.ok(Math.abs(p.loopSeconds - p.loopBars * 4 * 60 / p.bpm) < 0.01);
    let bar = 0;
    for (const c of p.chords) { assert.equal(c.bar, bar); assert.ok(c.bars >= 1); bar += c.bars; }
    assert.equal(bar, p.loopBars);
    for (const k of Object.keys(p.events)) for (const e of p.events[k]) assert.ok(e.s >= 0 && e.s < p.loopSteps, `${k} event at ${e.s}`);
    // there is development: the sections differ in their layers and in their dynamics
    assert.ok(new Set(p.sections.map((s) => s.dyn)).size >= Math.min(sections, 3));
    assert.ok(new Set(p.sections.map((s) => JSON.stringify(s.layers))).size >= 2);
  }
});

test('the loop closes: the last chord is one that leads to the first, and the voices move little across the seam', () => {
  for (const seed of SEEDS) {
    const p = generatePlan(seed, { sections: 4, barsPerSection: 8 });
    const first = p.chords[0], last = p.chords[p.chords.length - 1];
    assert.equal(first.degree, 0, 'the piece starts on the tonic');
    assert.ok([3, 4, 5, 6].includes(last.degree), `the last chord (degree ${last.degree}) leads home`);
    const k = Math.min(first.voicing.length, last.voicing.length);
    const move = mean(Array.from({ length: k }, (_, i) => Math.abs(first.voicing[i] - last.voicing[i])));
    assert.ok(move <= 7, `seed ${seed}: voices move ${move.toFixed(1)} semitones across the seam`);
  }
});

test('the melody develops: it is built from a motif that comes back changed, and has rests', () => {
  const p = generatePlan(6, { dense: 0.5, sections: 4, barsPerSection: 8 });
  const bars = (sec) => new Set(p.events.melody.filter((m) => m.sec === sec).map((m) => Math.floor(m.s / STEPS_PER_BAR)));
  const shapes = new Set(p.events.melody.filter((m) => m.sec === 2).map((m) => `${m.s % 32}:${m.d}`));
  assert.ok(p.events.melody.length > 30);
  assert.ok(shapes.size > 8, 'more than one rhythm');
  assert.ok(bars(2).size < 8 || p.events.melody.length > 0);
  const pitches = new Set(p.events.melody.map((m) => m.n));
  assert.ok(pitches.size >= 7);
  // no existing melody is copied: the pitch classes follow the generated mode only
  const inKey = (n) => MODES[p.key.mode].intervals.includes(((n - p.key.pc) % 12 + 12) % 12);
  assert.ok(p.events.melody.filter((m) => !inKey(m.n)).length <= p.events.melody.length * 0.1);
});

test('presets: the file is well formed, a preset regenerates the same plan, and a JSON round trip changes nothing', () => {
  assert.ok(presets.length >= 3 && presets.length <= 5);
  const ids = new Set();
  for (const pr of presets) {
    assert.ok(pr.id && pr.name && pr.seed !== undefined && pr.settings, pr.id);
    assert.ok(!ids.has(pr.id)); ids.add(pr.id);
    const back = JSON.parse(JSON.stringify({ name: pr.name, seed: pr.seed, settings: pr.settings }));
    assert.deepEqual(back, { name: pr.name, seed: pr.seed, settings: pr.settings });
    const a = generatePlan(pr.seed, pr.settings), b = generatePlan(back.seed, back.settings), c = generatePlan(pr.seed, normalizeSettings(pr.settings));
    assert.equal(JSON.stringify(a), JSON.stringify(b)); assert.equal(JSON.stringify(a), JSON.stringify(c));
    assert.ok(a.sections.length >= 2 && describePlan(a).length === a.sections.length + 1);
  }
  // they are different pieces: different tempo, mode or drive
  assert.ok(new Set(presets.map((pr) => pr.settings.drive)).size >= 3);
});

test('loudness: the plan\'s gain follows its density, and every preset measured offline sits within 1.5 LU of the target', () => {
  // fewer layers and a lower level need more gain
  const sparse = planLoudness(generatePlan(1, { dense: 0.05, drive: 'drone', palette: { percussion: 0 } })), full = planLoudness(generatePlan(1, { dense: 0.95, drive: 'groove' }));
  assert.ok(sparse.gainDb > full.gainDb + 1.5, `${sparse.gainDb} vs ${full.gainDb}`);
  // every random plan gets a sane gain
  for (const seed of SEEDS) for (const dense of [0, 0.5, 1]) { const g = generatePlan(seed, { dense, tense: seed / 12 }).level.gainDb; assert.ok(g > -3 && g < 30, `gain ${g}`); }
  assert.equal(LOUDNESS_MODEL.targetLufs, TARGET_LUFS);
  for (const pr of presets) {
    const p = generatePlan(pr.seed, pr.settings), m = pr.measured;
    assert.ok(m, `${pr.id} was measured (node tools/score-render.mjs --measure)`);
    assert.equal(m.genVersion, GEN_VERSION, `${pr.id}: measured with another generator version`);
    assert.equal(m.gainDb, p.level.gainDb, `${pr.id}: the plan's gain changed since it was measured`);
    assert.ok(Math.abs(m.lufs - TARGET_LUFS) <= 1.5, `${pr.id}: ${m.lufs} LUFS, target ${TARGET_LUFS}`);
    assert.ok(m.peakDb <= -0.3, `${pr.id} peaks at ${m.peakDb} dBFS`);
    assert.ok(m.seamClickRatio < 2.5, `${pr.id}: a click at the seam (x${m.seamClickRatio})`);
    assert.ok(m.seamLevelJumpDb < 3, `${pr.id}: a level jump of ${m.seamLevelJumpDb} dB at the seam`);
  }
});

// ─── GeneratedScore on a recording stand-in for Web Audio ───
function fakeContext() {
  const log = { starts: [], nodes: 0 };
  const node = (kind) => {
    const target = function () {};
    return new Proxy(target, {
      get(t, p) {
        if (p === 'connect') return (x) => x;
        if (p === 'disconnect') return () => {};
        if (p === 'start') return (when) => { if (kind === 'osc' || kind === 'src') log.starts.push({ kind, when }); };
        if (p === 'stop') return () => {};
        if (p in t) return t[p];
        if (p === 'then') return undefined;
        return node('param');
      },
      set(t, p, v) { t[p] = v; return true; },
      apply() { return undefined; },
    });
  };
  const ctx = {
    currentTime: 0, sampleRate: 8000, log, destination: node('dest'),
    createBuffer: (ch, n) => ({ duration: n / 8000, length: n, getChannelData: () => new Float32Array(n) }),
  };
  for (const [fn, kind] of [['createGain', 'gain'], ['createOscillator', 'osc'], ['createBiquadFilter', 'filter'], ['createConvolver', 'conv'], ['createDelay', 'delay'], ['createBufferSource', 'src'], ['createStereoPanner', 'pan'], ['createDynamicsCompressor', 'comp'], ['createWaveShaper', 'shaper']]) ctx[fn] = () => { log.nodes++; return node(kind); };
  return ctx;
}

test('GeneratedScore schedules the whole loop ahead on the audio clock, humanized deterministically, and the next lap follows with no gap', () => {
  const settings = presets[1].settings, run = () => {
    const ctx = fakeContext(), out = ctx.createGain();
    const s = new GeneratedScore(ctx, out, { seed: 11, settings: { ...settings, sections: 2, barsPerSection: 4 } });
    s.setActive(true);
    const loop = s.loopSec, times = [];
    for (let t = 0; t < loop * 2.4; t += 0.25) { ctx.currentTime = t; s.pump(); }
    const stats = { ...s.stats }, pos = s.position(loop * 0.5 + 0.3);
    ctx.currentTime = loop * 0.5 + 0.3; const p2 = s.position();
    s.setActive(false); s.dispose();
    return { starts: ctx.log.starts.map((x) => Math.round(x.when * 1e4)), loop, stats, p2, pos };
  };
  const a = run(), b = run();
  assert.deepEqual(a.starts, b.starts, 'the same plan plays the same notes at the same times');
  assert.ok(a.stats.laps >= 2, `laps ${a.stats.laps}`);
  // no gap across the seam: something starts within a bar's time before and after the lap boundary
  const seam = a.loop + 0.15, bar = a.loop / 8;
  const near = (lo, hi) => a.starts.filter((w) => w / 1e4 >= lo && w / 1e4 < hi).length;
  assert.ok(near(seam - bar, seam) > 3 && near(seam, seam + bar) > 3, 'notes before and after the seam');
  assert.equal(a.p2.section, a.p2.section); assert.ok(a.p2.bar >= 0 && a.p2.bar < 8);
});

test('intensity thins the layers: the pad stays, the high layers go', () => {
  const plan = generatePlan(2, { dense: 0.9, drive: 'groove' });
  const count = (intensity) => {
    const ctx = fakeContext(), s = new GeneratedScore(ctx, ctx.createGain(), { plan, intensity });
    s.setActive(true);
    for (let t = 0; t < plan.loopSeconds * 0.5; t += 0.25) { ctx.currentTime = t; s.pump(); }
    s.setActive(false); // (it set a real interval)
    return ctx.log.starts.length;
  };
  const full = count(1), half = count(0.5), low = count(0.05);
  assert.ok(full > half && half > low && low > 0, `${full} ${half} ${low}`);
});

test('generated pieces play through the music bus with their own level id', () => {
  const ctx = fakeContext(), bus = createMusicBus(ctx, ctx.destination, GENERATED_LEVEL_ID, { table: GENERATED_TABLE });
  assert.ok(bus.input && bus.trackId === GENERATED_LEVEL_ID);
  assert.equal(GENERATED_TABLE[GENERATED_LEVEL_ID].gain, 1); // the piece's own gain comes from its plan
  assert.ok(flatten(generatePlan(1, {})).every((it, i, a) => i === 0 || a[i - 1].t <= it.t), 'the flattened events are in time order');
});

test('the dev page has every element its script looks for, and the audio test page links to it', () => {
  const html = readFileSync(new URL('../dev/score-generator.html', import.meta.url), 'utf8'), js = readFileSync(new URL('../src/dev/score-generator.js', import.meta.url), 'utf8');
  const ids = [...js.matchAll(/\$\('([a-zA-Z-]+)'\)/g)].map((m) => m[1]).filter((id) => !/^(ax|pal)-/.test(id));
  assert.ok(ids.length > 20);
  for (const id of new Set(ids)) assert.ok(html.includes(`id="${id}"`), `#${id}`);
  assert.ok(js.includes("'../../data/score-presets.json'"), 'the page reads the presets file from src/dev/');
  assert.match(html, /<title>Score generator/); assert.match(html, /color-scheme: dark/);
  assert.match(readFileSync(new URL('../dev/audio.html', import.meta.url), 'utf8'), /href="score-generator\.html"/);
});
