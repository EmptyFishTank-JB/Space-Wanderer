// The audio's guard (src/audio/guard.js) and the sound modules behind it (flightsound.js, engine.js), on a fake AudioContext whose params
// throw on a value that isn't finite, as Chrome's do: no NaN or Infinity reaches Web Audio, whatever the flight hands the sound; a one-shot
// asked for every frame isn't stacked; the per-frame params aren't re-set every frame for nothing (the call count doesn't grow with the frame
// rate: the owner's uncapped card); and a context lost to an error lets the game go on silent and is built again. (The climb out of Mavis
// 1102's storm deck crashed the page on the owner's card, 2026-12-28, the AudioContext reporting an error first.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTarget, paramValue, oneShotOpts, cleanThunder, guardStats, MIN_GAP_MS, REFRESH_MS } from '../src/audio/guard.js';
import { FlightAudio } from '../src/audio/flightsound.js';
import { AudioEngine } from '../src/audio/engine.js';
import { data } from './helpers.mjs';

// ── a fake AudioContext: any create*, params that check their values as Chrome's do ──
const RANGES = { frequency: [0, 24000], detune: [-153600, 153600], Q: [-3.4e38, 3.4e38], pan: [-1, 1], playbackRate: [-3.4e38, 3.4e38], gain: [-3.4e38, 3.4e38] };
function fakeCtx() {
  const log = { calls: 0, bad: [], started: 0, made: 0 };
  const listeners = {};
  const param = (name) => {
    const [minValue, maxValue] = RANGES[name] || [-3.4e38, 3.4e38];
    const p = { name, minValue, maxValue, _v: 0 };
    const chk = (m, ...a) => { log.calls++; for (const x of a) if (typeof x === 'number' && !Number.isFinite(x)) { log.bad.push(`${name}.${m}(${a.join(', ')})`); throw new TypeError(`Failed to execute '${m}' on 'AudioParam': The provided float value is non-finite.`); } };
    for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) p[m] = (...a) => { chk(m, ...a); return p; };
    p.setValueCurveAtTime = (curve, t, d) => { chk('setValueCurveAtTime', ...Array.from(curve), t, d); return p; };
    Object.defineProperty(p, 'value', { get: () => p._v, set: (v) => { chk('value', v); p._v = v; } });
    return p;
  };
  const PARAMS = new Set(['gain', 'frequency', 'Q', 'detune', 'pan', 'playbackRate', 'threshold', 'ratio', 'attack', 'release', 'knee', 'offset', 'positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ', 'delayTime']);
  const node = () => {
    log.made++;
    const own = { params: {}, onended: null };
    const n = new Proxy(own, {
      get(o, k) {
        if (PARAMS.has(k)) return (o.params[k] ||= param(k));
        if (k === 'connect') return (x) => x;
        if (k === 'disconnect') return () => {};
        if (k === 'start') return () => { log.started++; };
        if (k === 'stop') return () => {};
        if (k === 'getFrequencyResponse' || k === 'getFloatTimeDomainData' || k === 'getByteFrequencyData') return () => {};
        if (k === 'addEventListener') return () => {};
        return o[k];
      },
      set(o, k, v) { o[k] = v; return true; },
    });
    return n;
  };
  const ctx = {
    sampleRate: 4000, currentTime: 1, state: 'running', destination: node(), log,
    listener: new Proxy({}, { get: (o, k) => (k.startsWith('position') || k.startsWith('forward') || k.startsWith('up') ? (o[k] ||= param(k)) : () => {}) }),
    createBuffer: (ch, n, sr) => { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { numberOfChannels: ch, length: n, sampleRate: sr, duration: n / sr, getChannelData: (i) => d[i] }; },
    createPeriodicWave: () => ({}),
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    dispatch(type) { for (const fn of listeners[type] || []) fn({ type }); },
    resume: async () => { ctx.state = 'running'; },
    close: async () => { ctx.state = 'closed'; ctx.dispatch('statechange'); },
  };
  return new Proxy(ctx, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && k.startsWith('create') ? () => node() : undefined) });
}

/** A flight state with every number broken: what a NaN or an Infinity upstream (a division by a zero dt, a bad read of the air) would hand the sound. */
const BROKEN = { active: true, mode: 'normal', throttle: NaN, boost: true, sc: Infinity, scoop: NaN, heat: Infinity, glide: NaN, charge: NaN, firing: false, alarm: false,
  speeder: { throttle: NaN, boost: Infinity, pitch: NaN, speed: -Infinity, wind: NaN, air: Infinity, tube: { section: 'tube', speed: NaN, wall: Infinity, over: NaN } } };

test('setTarget: a value that is not finite never reaches the param; one out of range is brought inside it', () => {
  const ctx = fakeCtx(), g = ctx.createGain(), o = ctx.createOscillator();
  const n0 = guardStats.nonFinite;
  for (const v of [NaN, Infinity, -Infinity, undefined, '3']) assert.equal(setTarget(g.gain, v, 1, 0.1, 0), false);
  assert.equal(setTarget(g.gain, 0.5, NaN, 0.1, 0), false, 'a time that is not finite: dropped');
  assert.equal(setTarget(g.gain, 0.5, 1, 0, 0), false, 'no time constant: dropped');
  assert.equal(ctx.log.calls, 0, 'nothing reached the param');
  assert.equal(guardStats.nonFinite - n0, 7);
  assert.equal(setTarget(o.frequency, 1e9, 1, 0.1, 0), true);
  assert.equal(paramValue(o.frequency, 1e9), 24000);
  assert.equal(paramValue(o.frequency, -5), 0);
  assert.equal(ctx.log.bad.length, 0);
});

test('setTarget: the same target is not set again every frame, small moves at most once in MIN_GAP_MS, big moves at once, a refresh each REFRESH_MS', () => {
  const ctx = fakeCtx(), g = ctx.createGain();
  assert.equal(setTarget(g.gain, 0.3, 1, 0.1, 0), true);
  // a thousand frames a second, the same value: nothing more until the refresh
  let made = 0;
  for (let ms = 1; ms < REFRESH_MS; ms++) if (setTarget(g.gain, 0.3, 1, 0.1, ms)) made++;
  assert.equal(made, 0);
  assert.equal(setTarget(g.gain, 0.3, 1, 0.1, REFRESH_MS + 1), true, 'refreshed');
  // a slow sweep at a thousand frames a second: about one call in MIN_GAP_MS
  made = 0;
  const t0 = REFRESH_MS + 1;
  for (let i = 1; i <= 1000; i++) if (setTarget(g.gain, 0.3 + i * 1e-4, 1, 0.1, t0 + i)) made++;
  assert.ok(made <= Math.ceil(1000 / MIN_GAP_MS) + 1 && made >= 1000 / MIN_GAP_MS / 2, `${made} calls for a second of a slow sweep`);
  // a big move goes through at once
  assert.equal(setTarget(g.gain, 0.9, 1, 0.1, t0 + 1000.5), true);
});

test('oneShotOpts and cleanThunder: a broken one-shot is made finite (a loudness that is not finite is silence); broken thunder is not played', () => {
  assert.deepEqual(oneShotOpts({ k: NaN, pan: NaN, size: Infinity }), { k: 0, pan: 0, size: 60, snap: 0 });
  assert.equal(oneShotOpts({}).k, 1);
  assert.equal(oneShotOpts({ k: 9, pan: -7 }).k, 4);
  assert.equal(oneShotOpts({ k: 9, pan: -7 }).pan, -1);
  const ok = { delay: 3, loud: 0.8, lp: 900, dur: 2, crack: 0.2, bins: new Float32Array([0.2, 1, 0.5]) };
  assert.ok(cleanThunder(ok));
  for (const bad of [null, { ...ok, delay: NaN }, { ...ok, lp: Infinity }, { ...ok, dur: NaN }, { ...ok, bins: new Float32Array([0.2, NaN]) }, { ...ok, bins: new Float32Array(0) }]) assert.equal(cleanThunder(bad), null);
});

test('the flight sound: a state full of NaN and Infinity reaches no param and throws nothing into the frame', () => {
  const ctx = fakeCtx(), fa = new FlightAudio();
  fa.attach(ctx, ctx.createGain());
  try {
    ctx.log.bad.length = 0;
    for (let i = 0; i < 50; i++) { fa.update(BROKEN, i % 2 ? NaN : 0); fa.redline({ on: true, k: NaN, heat: Infinity, tumble: Infinity }, NaN); fa.city(null, NaN); }
    fa.play('boom', { k: NaN, size: Infinity }); fa.play('hullGroan', { k: 1, pan: NaN }); fa.ping(NaN, Infinity, NaN);
    fa.thunder({ delay: NaN, loud: 1, lp: 900, dur: 1, bins: new Float32Array([1]) }); fa.thunder({ delay: 1, loud: 1, lp: 900, dur: NaN, bins: new Float32Array([NaN]) });
    fa.thunder({ delay: 1, loud: 0.8, lp: 900, dur: 1.5, crack: 0.3, bins: new Float32Array([0.2, 1, 0.4]) });
    assert.deepEqual(ctx.log.bad, [], 'no value that is not finite reached Web Audio');
    assert.equal(fa.faults, 0, 'nothing failed inside the sound either');
  } finally { fa.detach(); }
});

test('the flight sound: a one-shot asked for every frame plays once, and the voices sounding at once are capped', () => {
  const ctx = fakeCtx(), fa = new FlightAudio();
  fa.attach(ctx, ctx.createGain());
  try {
    const s0 = ctx.log.started;
    fa.play('hullGroan');
    const one = ctx.log.started - s0;
    assert.ok(one > 0);
    for (let i = 0; i < 600; i++) fa.play('hullGroan'); // (a frame's worth of asks, all at once)
    assert.equal(ctx.log.started - s0, one, 'not stacked');
    assert.ok(fa.dropped >= 600);
    // many different one-shots at once: the voices stop at the cap (and free up as they end)
    const names = ['zap', 'burst', 'mc', 'cannon', 'shieldHit', 'hullHit', 'boom', 'whoosh', 'gate', 'kick', 'chime', 'crash', 'scrape', 'boost', 'drop', 'jump', 'arrive', 'clamp', 'beep', 'alarm', 'redlineOn', 'redlineOff', 'redlineVent', 'redlineAlarm', 'redlineFail', 'hullCreak', 'ping', 'scoop', 'step', 'gear', 'klaxon', 'hiss', 'claw', 'slug', 'thud', 'hurt'];
    for (const n of names) fa.play(n);
    assert.ok(fa.voices <= 96 + 12, `${fa.voices} voices`);
  } finally { fa.detach(); }
});

test('the flight sound: the per-frame params are not re-set every frame for nothing (the call count does not grow with the frame rate)', () => {
  const ctx = fakeCtx(), fa = new FlightAudio();
  fa.attach(ctx, ctx.createGain());
  try {
    const s = { active: true, mode: 'normal', throttle: 1, boost: false, sc: 0, scoop: 0, heat: 0.2, charge: 0, firing: false, alarm: false };
    fa.update(s, 0.002); fa.redline({ on: false, k: 0, heat: 0.2, tumble: 0 }, 0.002);
    const c0 = ctx.log.calls;
    for (let i = 0; i < 500; i++) { fa.update(s, 0.002); fa.redline({ on: false, k: 0, heat: 0.2, tumble: 0 }, 0.002); } // (500 frames as fast as the loop goes: an uncapped card)
    const per = (ctx.log.calls - c0) / 500;
    assert.ok(per < 2, `${per.toFixed(2)} param calls a frame once nothing changes (each layer's params were set every frame before: about 70)`);
  } finally { fa.detach(); }
});

test('a lost context: the flight sound lets go of it, the window builds another (a key press, or after a moment), and the game goes on silent past the limit', async () => {
  const made = [];
  const was = globalThis.AudioContext;
  globalThis.AudioContext = function () { const c = fakeCtx(); made.push(c); return c; };
  try {
    const eng = new AudioEngine({ data, cameras: { feeds: [] } }), fa = new FlightAudio();
    await eng.enable();
    assert.equal(made.length, 1);
    fa.attach(eng.ctx, eng.master, eng.levels);
    const first = eng.ctx;
    first.dispatch('error'); // ("The AudioContext encountered an error from the audio device or the WebAudio renderer")
    assert.equal(eng.ctx, null, 'the window let go of it');
    assert.equal(fa.ctx, null, 'the flight sound let go of it');
    assert.equal(fa.idle, null, 'its timer stopped');
    fa.update({ active: true, mode: 'normal', throttle: 1 }, 0.016); fa.play('beep'); // (the frame goes on: nothing happens, nothing throws)
    eng.update({});
    await eng.enable(); // (the next key press builds it again)
    assert.equal(made.length, 2);
    assert.notEqual(eng.ctx, first);
    fa.attach(eng.ctx, eng.master, eng.levels); // (as the pilot does when the window has a context and the flight sound none)
    assert.equal(fa.ctx, eng.ctx);
    fa.detach();
    // lost too often: silent from then on
    eng.losses = 6; eng.ctx.dispatch('error');
    assert.equal(await eng.enable(), false);
    assert.equal(eng.ctx, null);
  } finally { globalThis.AudioContext = was; }
});
