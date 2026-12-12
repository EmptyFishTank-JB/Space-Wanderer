// The volume settings (src/audio/volume.js): the levels' steps and storage, how a level scales a gain, which channel each
// of the engine's layers feeds, the AUDIO screen's keys; and the engine and the flight's sound applying them to a graph
// (a stand-in for Web Audio's: the gain nodes' values are read back).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import {
  CHANNELS, CHANNEL_IDS, LEVEL_STEP, VOLUME_KEY, defaultLevels, snapLevel, stepLevel, levelAt, fractionOf, gainOf, cleanLevels,
  loadLevels, saveLevels, channelOfLayer, masterGain, AUDIO_ROWS, audioKey, audioNote, levelText,
} from '../src/audio/volume.js';
import { computeMix, roomHops, listenerFor } from '../src/audio/mix.js';
import { fresh } from './helpers.mjs';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test('four channels, each at 100 by default: master, music, effects, ambience', () => {
  assert.deepEqual(CHANNEL_IDS, ['master', 'music', 'effects', 'ambience']);
  assert.deepEqual(defaultLevels(), { master: 100, music: 100, effects: 100, ambience: 100 });
  assert.equal(CHANNELS.every((c) => c.label === c.label.toUpperCase() && c.note), true);
});

test('levels go 0 to 100 in steps of 5, held at the ends', () => {
  assert.equal(LEVEL_STEP, 5);
  assert.equal(stepLevel(100, 1), 100);
  assert.equal(stepLevel(100, -1), 95);
  assert.equal(stepLevel(0, -1), 0);
  assert.equal(stepLevel(0, 1), 5);
  assert.equal(stepLevel(50, 1, 4), 70);
  assert.equal(snapLevel(52), 50); assert.equal(snapLevel(53), 55);
  assert.equal(snapLevel(-20), 0); assert.equal(snapLevel(250), 100);
  assert.equal(snapLevel('abc'), 100); assert.equal(snapLevel(undefined), 100);
  // the pointer on a track: its ends are 0 and 100, between them a whole step
  assert.equal(levelAt(0), 0); assert.equal(levelAt(1), 100); assert.equal(levelAt(0.5), 50); assert.equal(levelAt(0.333), 35);
  assert.equal(levelAt(-3), 0); assert.equal(levelAt(7), 100); assert.equal(levelAt(NaN), 0);
  assert.equal(fractionOf(25), 0.25);
  assert.equal(levelText(35), '35%');
});

test('a level scales a gain: 100 is the gain the game always had, 0 is silence, and in between a squared taper', () => {
  assert.equal(gainOf(100), 1);
  assert.equal(gainOf(0), 0);
  assert.equal(gainOf(50), 0.25);
  let last = -1;
  for (let l = 0; l <= 100; l += 5) { const g = gainOf(l); assert.ok(g > last || l === 0, `rising at ${l}`); last = g; }
  // the master over the mix's own 0.9 (or 0, muted)
  assert.equal(masterGain(0.9, defaultLevels()), 0.9);
  assert.equal(masterGain(0.9, { ...defaultLevels(), master: 50 }), 0.9 * 0.25);
  assert.equal(masterGain(0, defaultLevels()), 0);
});

test('the mix at the default master is as it was: 0.9, and 0 muted', () => {
  const s = fresh(), hops = roomHops(data), l = listenerFor(null, false);
  assert.equal(masterGain(computeMix(s, data, hops, l, { muted: false }).master, defaultLevels()), 0.9);
  assert.equal(masterGain(computeMix(s, data, hops, l, { muted: true }).master, { ...defaultLevels(), master: 100 }), 0);
});

test('levels are kept and read back, made good if they were not; any storage failure is the defaults', () => {
  const s = store();
  assert.deepEqual(loadLevels(s), defaultLevels(), 'nothing stored');
  assert.equal(saveLevels(s, { master: 80, music: 35, effects: 100, ambience: 0 }), true);
  assert.deepEqual(JSON.parse(s.getItem(VOLUME_KEY)), { master: 80, music: 35, effects: 100, ambience: 0 });
  assert.deepEqual(loadLevels(s), { master: 80, music: 35, effects: 100, ambience: 0 });
  assert.deepEqual(loadLevels(store({ [VOLUME_KEY]: '{"master":"61","music":"x","other":3}' })), { master: 60, music: 100, effects: 100, ambience: 100 });
  assert.deepEqual(loadLevels(store({ [VOLUME_KEY]: 'not json' })), defaultLevels());
  assert.deepEqual(loadLevels(store({ [VOLUME_KEY]: 'null' })), defaultLevels());
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(loadLevels(broken), defaultLevels());
  assert.equal(saveLevels(broken, defaultLevels()), false);
  assert.deepEqual(loadLevels(null), defaultLevels());
  assert.deepEqual(cleanLevels(undefined), defaultLevels());
});

test('each engine layer feeds one channel: the speaker music, the one-shots and comms effects, the rest ambience', () => {
  assert.equal(channelOfLayer('music'), 'music');
  for (const n of ['foley', 'pa', 'chirps', 'arc', 'airlock', 'comms', 'hullGroan']) assert.equal(channelOfLayer(n), 'effects', n);
  for (const n of ['reactor', 'vent', 'hum', 'cruise', 'evaWind', 'static', 'water']) assert.equal(channelOfLayer(n), 'ambience', n);
});

test('the AUDIO screen: a row each for the four sliders, the mute and back', () => {
  assert.deepEqual(AUDIO_ROWS.map((r) => r.id), ['master', 'music', 'effects', 'ambience', 'mute', 'back']);
  const st = { levels: { master: 100, music: 50, effects: 0, ambience: 100 } };
  // up and down wrap
  assert.equal(audioKey(0, 'ArrowUp', st).sel, 5);
  assert.equal(audioKey(5, 'ArrowDown', st).sel, 0);
  // left and right step the picked slider by 5, held at its ends
  assert.deepEqual(audioKey(1, 'ArrowLeft', st).set, ['music', 45]);
  assert.deepEqual(audioKey(1, 'ArrowRight', st).set, ['music', 55]);
  assert.equal(audioKey(0, 'ArrowRight', st).set, null, 'already 100');
  assert.equal(audioKey(2, 'ArrowLeft', st).set, null, 'already 0');
  assert.equal(audioKey(0, 'Enter', st).set, null, 'Enter does nothing to a slider');
  // the mute: Enter, Space and E flip it; left and right no longer do (the D-pad only navigates: A switches, a toggle row has nothing to step)
  for (const k of ['Enter', ' ', 'e']) assert.equal(audioKey(4, k, st).mute, true, k);
  for (const k of ['ArrowLeft', 'ArrowRight']) assert.equal(audioKey(4, k, st).mute, false, k);
  assert.equal(audioKey(1, 'Enter', st).mute, false);
  // back
  assert.equal(audioKey(5, 'Enter', st).back, true);
  for (const k of ['Escape', 'Backspace', 'p']) assert.equal(audioKey(2, k, st).back, true, k);
  assert.equal(audioKey(5, 'ArrowLeft', st).back, false);
  assert.match(audioNote('mute'), /M KEY/);
  assert.match(audioNote('music', true), /MUTED/);
  for (const r of AUDIO_ROWS) for (const ch of audioNote(r.id) + audioNote(r.id, true) + r.label) assert.ok(/[A-Z0-9 ,.:'%/]/.test(ch), `"${ch}" in the pixel font's letters`);
});

// ── a stand-in for Web Audio's graph, enough for the engine and the flight's sound to build on ──
const param = (v = 0) => ({ value: v, setTargetAtTime(x) { this.value = x; }, setValueAtTime(x) { this.value = x; }, linearRampToValueAtTime(x) { this.value = x; }, exponentialRampToValueAtTime(x) { this.value = x; }, cancelScheduledValues() {} });
function node(kind) {
  const n = { kind, to: [], connect(x) { this.to.push(x); return x; }, disconnect() {}, start() {}, stop() {}, gain: param(1), frequency: param(440), Q: param(1), detune: param(0), pan: param(0), threshold: param(), ratio: param(), attack: param(), release: param(), type: 'sine', fftSize: 0, buffer: null, loop: false, curve: null };
  return n;
}
function fakeContext() {
  const ctx = { currentTime: 0, state: 'running', sampleRate: 8000, destination: node('dest'), nodes: [], async resume() {} };
  for (const f of ['Gain', 'Oscillator', 'BiquadFilter', 'BufferSource', 'DynamicsCompressor', 'Analyser', 'Convolver', 'StereoPanner', 'WaveShaper']) ctx[`create${f}`] = () => { const n = node(f.toLowerCase()); ctx.nodes.push(n); return n; };
  ctx.createBuffer = (ch, len) => ({ numberOfChannels: ch, length: len, getChannelData: () => new Float32Array(len) });
  return ctx;
}
/** Whether node a reaches node b through its connections. */
const reaches = (a, b, seen = new Set()) => { if (a === b) return true; if (seen.has(a)) return false; seen.add(a); return a.to.some((n) => reaches(n, b, seen)); };

test('the engine applies the levels to its graph: master on the output, each layer on its channel; mute and levels tell the listeners', async () => {
  const saved = globalThis.AudioContext;
  const ctx = fakeContext();
  globalThis.AudioContext = function () { return ctx; };
  try {
    const { AudioEngine } = await import('../src/audio/engine.js');
    const cameras = { feeds: [] };
    const e = new AudioEngine({ data, cameras });
    const told = [];
    e.onChange((x) => told.push([x.muted, { ...x.levels }]));
    e.setLevel('music', 40);
    assert.equal(e.levels.music, 40);
    assert.equal(told.length, 1);
    e.setLevel('music', 40); assert.equal(told.length, 1, 'no change, no telling');
    e.setLevel('nope', 5); assert.equal(e.levels.nope, undefined);
    e.setMuted(true); assert.equal(told.length, 2); e.setMuted(true); assert.equal(told.length, 2);
    e.setMuted(false);
    // built after the levels were set: the music layer's channel gain starts at the music level's gain, the rest at 1
    await e.enable();
    assert.equal(e.chans.music.length, 1);
    assert.equal(e.chans.music[0].gain.value, gainOf(40));
    assert.ok(e.chans.effects.length >= 10 && e.chans.ambience.length >= 20);
    assert.ok(e.chans.effects.every((g) => g.gain.value === 1) && e.chans.ambience.every((g) => g.gain.value === 1));
    // live: a level change reaches every gain node of its channel
    e.setLevel('effects', 60); assert.ok(e.chans.effects.every((g) => g.gain.value === gainOf(60)));
    e.setLevel('ambience', 0); assert.ok(e.chans.ambience.every((g) => g.gain.value === 0));
    e.setLevels({ master: 70, music: 100, effects: 100, ambience: 100 });
    assert.ok(e.chans.effects.every((g) => g.gain.value === 1) && e.chans.music[0].gain.value === 1);
    // every channel gain sits between its layer and the output (reaches the master)
    for (const g of [...e.chans.music, ...e.chans.effects, ...e.chans.ambience]) assert.ok(reaches(g, e.master), 'reaches the master');
    // the master's gain: the mix's 0.9 times the master level's, 0 when muted
    const fr = { state: fresh(), data, feedDef: null, view: null, t: 0, pos: { room: 'bridge' } };
    e.noTraveler = true;
    e.setLevel('master', 50); e.update(fr);
    assert.ok(Math.abs(e.master.gain.value - 0.9 * 0.25) < 1e-9, `master ${e.master.gain.value}`);
    e.setLevel('master', 100); e.update(fr);
    assert.ok(Math.abs(e.master.gain.value - 0.9) < 1e-9);
    e.setMuted(true); e.update(fr);
    assert.equal(e.master.gain.value, 0);
  } finally { globalThis.AudioContext = saved; }
});

test('the flight\'s sound sends the score to the music channel, the one-shots and the guns\' hum to effects, the drive and the roar to ambience', async () => {
  const ctx = fakeContext(), out = node('out');
  const { FlightAudio } = await import('../src/audio/flightsound.js');
  const f = new FlightAudio();
  const realSet = globalThis.setInterval; globalThis.setInterval = () => 0;
  try { f.attach(ctx, out, { master: 100, music: 30, effects: 60, ambience: 90 }); } finally { globalThis.setInterval = realSet; }
  assert.equal(f.bus.music.gain.value, gainOf(30));
  assert.equal(f.bus.effects.gain.value, gainOf(60));
  assert.equal(f.bus.ambience.gain.value, gainOf(90));
  assert.ok(reaches(f.sfx, f.bus.effects) && !reaches(f.sfx, f.bus.ambience), 'one-shots: effects');
  assert.ok(reaches(f.music.bus, f.bus.music) && !reaches(f.music.bus, f.bus.effects), 'the score: music');
  assert.ok(reaches(f.L.engine.g, f.bus.ambience) && reaches(f.L.drone.g, f.bus.ambience) && reaches(f.L.roar.g, f.bus.ambience), 'the drive: ambience');
  assert.ok(reaches(f.L.beam.g, f.bus.effects) && !reaches(f.L.beam.g, f.bus.ambience), 'the beam: effects');
  for (const b of Object.values(f.bus)) assert.ok(reaches(b, out), 'all of it reaches the output');
  f.setLevels({ music: 0, effects: 100 });
  assert.equal(f.bus.music.gain.value, 0); assert.equal(f.bus.effects.gain.value, 1); assert.equal(f.bus.ambience.gain.value, gainOf(90));
  // before it's attached the levels are only kept
  const g = new FlightAudio(); g.setLevels({ music: 10 }); assert.equal(g.levels.music, 10);
});
