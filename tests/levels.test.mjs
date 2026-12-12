// The music levels (src/audio/levels.js): every track has a gain, the measured loudness of each (rendered offline in
// Chromium by tools/measure-audio.mjs, kept in data/audio-levels-measured.json) lands within a tolerance of the target,
// every one reads on a small speaker, and the bus every track plays through is what the table says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { ENTRIES } from '../src/dev/audio-catalog.js';
import { IMPROVED } from '../src/audio/improved/index.js';
import { TRACKS, TARGET_LUFS, TOLERANCE_LU, LIMITER, BASS, levelOf, gainDb, createMusicBus, softClipCurve, bassCurve } from '../src/audio/levels.js';
import { analyze, integrated, highpass, SAMPLE_RATE } from '../tools/loudness.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const measured = JSON.parse(read('data/audio-levels-measured.json'));
const delivered = JSON.parse(read('dev/scores.json')).map((s) => `delivered-${s.id}`);
// every music track the page can play through the levels bus (the in-room speaker and the original WAV are not the score)
const playable = [...ENTRIES.filter((e) => e.group === 'music' && ['mood', 'score', 'sirens', 'improved'].includes(e.how.type)).map((e) => e.id), ...delivered];

test('every music track has a gain and a bass amount in the table, and the table has nothing else', () => {
  assert.ok(playable.length >= 20, `found ${playable.length} tracks`);
  for (const id of playable) {
    const L = TRACKS[id];
    assert.ok(L, `${id} is in the table`);
    assert.ok(Number.isFinite(L.gain) && L.gain > 0.05 && L.gain < 200, `${id}: gain ${L.gain}`);
    assert.ok(Number.isFinite(L.bass) && L.bass >= 0 && L.bass <= 1.5, `${id}: bass ${L.bass}`);
  }
  for (const id of Object.keys(TRACKS)) assert.ok(playable.includes(id), `${id} in the table is a track on the page`);
  assert.equal(levelOf('nonsense').gain, 1);
});

test('the target is in the asked range, and each track measured through the bus lands within the tolerance of it', () => {
  assert.ok(TARGET_LUFS >= -18 && TARGET_LUFS <= -16);
  assert.ok(TOLERANCE_LU <= 1);
  assert.ok(measured.final && measured.raw, 'both the raw and the final measurements are kept');
  for (const id of playable) {
    const m = measured.final[id];
    assert.ok(m, `${id} was measured`);
    assert.ok(Math.abs(m.lufs - TARGET_LUFS) <= TOLERANCE_LU, `${id}: ${m.lufs} LUFS-eq, target ${TARGET_LUFS} +/- ${TOLERANCE_LU}`);
    assert.ok(m.peakDb <= -0.3, `${id}: peak ${m.peakDb} dBFS does not clip`);
  }
});

test('the tracks were not alike before (the measured raw loudness spans over 15 LU) and the table\'s gains are what closed that', () => {
  const raw = playable.filter((id) => measured.raw[id]).map((id) => measured.raw[id].lufs);
  assert.ok(raw.length >= 16);
  assert.ok(Math.max(...raw) - Math.min(...raw) > 15, 'the raw spread');
  const fin = playable.map((id) => measured.final[id].lufs);
  assert.ok(Math.max(...fin) - Math.min(...fin) <= 2 * TOLERANCE_LU, 'the final spread');
  for (const id of playable) if (measured.raw[id] && !id.startsWith('improved-')) {
    // the table's gain is the right sign and size for what the raw measurement needed (the compressor and bass change a few dB of it)
    const need = TARGET_LUFS - measured.raw[id].lufs;
    assert.ok(Math.abs(gainDb(id) - need) < 12, `${id}: ${gainDb(id).toFixed(1)} dB for a need of ${need.toFixed(1)}`);
  }
});

test('every track reads on a small speaker: the loudness above 60 Hz and above 150 Hz is near the full loudness', () => {
  for (const id of playable) {
    const m = measured.final[id];
    assert.ok(m.lufs - m.lufs60 <= 5, `${id}: ${(m.lufs - m.lufs60).toFixed(1)} LU lost above a 60 Hz high-pass`);
    assert.ok(m.lufs - m.lufs150 <= 9, `${id}: ${(m.lufs - m.lufs150).toFixed(1)} LU lost above a 150 Hz high-pass`);
    assert.ok(m.lufs60 >= TARGET_LUFS - 5.5 && m.lufs150 >= TARGET_LUFS - 9, `${id} reads on a laptop`);
  }
});

test('the improved versions are separate entries next to their originals, which are untouched and still there', () => {
  assert.equal(IMPROVED.length, 4);
  for (const im of IMPROVED) {
    const at = ENTRIES.findIndex((e) => e.id === im.id), orig = ENTRIES.findIndex((e) => e.id === im.of);
    assert.ok(orig >= 0 && at === orig + 1, `${im.id} follows ${im.of}`);
    assert.match(ENTRIES[at].title, /\(improved\)$/);
    assert.equal(ENTRIES[orig].how.type === 'improved', false);
    assert.ok(existsSync(new URL(`../src/audio/improved/${im.module}`, import.meta.url)), `${im.module} exists`);
    assert.match(read(`src/audio/improved/${im.module}`), new RegExp(`export class ${im.cls}\\b`));
  }
  assert.equal(ENTRIES.filter((e) => e.how.type === 'improved').length, 4);
});

// ── the loudness module, on signals whose loudness is known ──
test('the loudness meter: a stereo 1 kHz sine at -20 dBFS reads about -20 LUFS, and silence reads nothing', () => {
  const n = SAMPLE_RATE * 8, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.1 * Math.sin(2 * Math.PI * 1000 * i / SAMPLE_RATE);
  assert.ok(Math.abs(integrated([x, x]) + 20) < 0.3, String(integrated([x, x])));
  assert.equal(integrated([new Float32Array(n)]), -Infinity);
  const low = new Float32Array(n);
  for (let i = 0; i < n; i++) low[i] = 0.1 * Math.sin(2 * Math.PI * 40 * i / SAMPLE_RATE);
  const a = analyze([low, low], { skip: 1 });
  assert.ok(a.below100 > 0.99 && a.lufs60 < a.lufs - 6, 'a 40 Hz tone is all low and nearly gone above a 60 Hz high-pass');
  assert.ok(highpass(low, 60, 4).slice(n / 2).every((v, i, arr) => i < 100 || Math.abs(v) < 0.1));
});

// ── the bus ──
const param = (v = 0) => ({ value: v, setTargetAtTime(x) { this.value = x; }, setValueAtTime(x) { this.value = x; }, cancelScheduledValues() {} });
function stub() {
  const ctx = { currentTime: 0, nodes: [] };
  const mk = (kind) => () => { const n = { kind, to: [], connect(x) { this.to.push(x); return x; }, disconnect() { this.to = []; }, gain: param(1), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), type: '', curve: null, oversample: 'none' }; ctx.nodes.push(n); return n; };
  for (const k of ['Gain', 'BiquadFilter', 'DynamicsCompressor', 'WaveShaper']) ctx[`create${k}`] = mk(k);
  return ctx;
}
const reaches = (a, b, seen = new Set()) => a === b || (!seen.has(a) && (seen.add(a), a.to.some((n) => reaches(n, b, seen))));

test('the bus applies the track\'s gain and bass, ends in the output through a limiter, and setTrack switches track', () => {
  const ctx = stub(), out = { kind: 'out', to: [] };
  const bus = createMusicBus(ctx, out, 'score-mining');
  assert.equal(bus.input.gain.value, TRACKS['score-mining'].gain);
  assert.equal(bus.amount.gain.value, TRACKS['score-mining'].bass);
  assert.ok(reaches(bus.input, out), 'the input reaches the output');
  assert.ok(bus.glue && bus.comp, 'a glue compressor and a limiter');
  assert.equal(bus.comp.threshold.value, LIMITER.thresholdDb);
  assert.ok(ctx.nodes.some((n) => n.kind === 'WaveShaper' && n.curve && n.curve.length === 2048), 'the bass saturator and the soft ceiling');
  bus.setTrack('mood-explore', 0.3);
  assert.equal(bus.input.gain.value, TRACKS['mood-explore'].gain);
  assert.equal(bus.trackId, 'mood-explore');
  // measuring a track untouched: no gain, no limiter
  const raw = createMusicBus(ctx, out, 'score-mining', { table: { 'score-mining': { gain: 1, bass: 0 } }, limiter: false });
  assert.equal(raw.input.gain.value, 1); assert.equal(raw.comp, null);
});

test('the soft ceiling never passes the limiter\'s ceiling and the bass curve is bounded', () => {
  const c = softClipCurve();
  assert.ok(c.every((v) => Math.abs(v) <= LIMITER.ceiling + 1e-6));
  assert.ok(Math.abs(c[1024] - 0) < 0.01 || Math.abs(c[1023]) < 0.01);
  for (let i = 1; i < c.length; i++) assert.ok(c[i] >= c[i - 1] - 1e-9, 'monotone');
  const b = bassCurve();
  assert.ok(b.every((v) => Math.abs(v) <= 2) && BASS.harmonicFrom > BASS.lowHz);
});

test('the audio page and the game\'s score both play through the bus', () => {
  assert.match(read('src/dev/audiotest.js'), /createMusicBus/);
  assert.match(read('src/audio/flightsound.js'), /createMusicBus\(ctx, this\.bus\.music/);
  assert.match(read('src/audio/flightsound.js'), /setTrack\(`mood-\$\{m\}`/);
});
