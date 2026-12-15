// The controller's rumble (src/ui/haptics.js, the backend in src/platform.js), with the Gamepad API mocked: the mixer sums and clamps,
// continuous layers are refreshed in short slices without the effects piling up, one-shots have their envelopes and duck the layers, everything stops
// on pause, blur and a pad going away, a browser with no actuator is left alone, the setting scales the lot and is kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHaptics, EFFECTS, SOUND_FX, TUNE, LEVELS, LEVEL_SCALE, DEFAULT_LEVEL, envAt, envPeak, shape } from '../src/ui/haptics.js';
import { createGamepadRumble, createWebPlatform } from '../src/platform.js';
import { controls, loadControls, stepRumble, toggleTriggerRumble } from '../src/ui/controls.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

/** A fake clock the test moves, and a pad whose actuator records what it is asked (and models effects that overlap). */
function rig({ effects = ['dual-rumble'], pulse = false, actuator = true, connected = true } = {}) {
  const r = { t: 0, calls: [], resets: 0, pad: null, pads: [] };
  const act = {
    effects,
    playEffect(type, p) { r.calls.push({ at: r.t, type, ...p }); return Promise.resolve('complete'); },
    reset() { r.resets++; r.calls.push({ at: r.t, type: 'reset' }); return Promise.resolve('complete'); },
  };
  r.pad = { id: 'Test Pad (Vendor: 045e)', connected, mapping: 'standard', ...(actuator ? { vibrationActuator: act } : {}), ...(pulse ? { hapticActuators: [{ pulse(v, ms) { r.calls.push({ at: r.t, type: 'pulse', v, ms }); return Promise.resolve(true); } }] } : {}) };
  r.pads = [r.pad];
  r.nav = { getGamepads: () => r.pads };
  r.backend = createGamepadRumble(r.nav, { clock: () => r.t * 1000 });
  return r;
}
/** The mixer on a rig, at HIGH (the scale 1) with a fixed random; each step moves the rig's clock. */
function mixer(r, opts = {}) {
  const h = createHaptics({ backend: r.backend, rng: () => 0, ...opts });
  h.setLevel('HIGH');
  const step = (dt = 0.016) => { r.t += dt; return h.step(dt); };
  return { h, step };
}
const near = (a, b, e = 0.012) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test('the table: every effect is a layer or a one-shot with motors in range, every sound maps to a one-shot', () => {
  for (const [id, d] of Object.entries(EFFECTS)) {
    assert.ok(d.kind === 'layer' || d.kind === 'shot', id);
    assert.ok(d.desc && d.desc.length > 8, `${id} says what it is`);
    for (const m of ['low', 'high', 'lt', 'rt']) { const g = Array.isArray(d[m]) ? d[m][0] : d[m]; assert.ok(g === undefined || (g >= 0 && g <= 1), `${id}.${m}`); }
    assert.ok(['low', 'high', 'lt', 'rt'].some((m) => d[m]), `${id} moves a motor`);
    if (d.kind === 'shot') assert.ok(d.decay > 0 && (d.priority ?? 1) <= 9, id);
  }
  for (const [name, id] of Object.entries(SOUND_FX)) assert.equal(EFFECTS[id] && EFFECTS[id].kind, 'shot', `${name} -> ${id}`);
  // the strong motor carries weight (impacts, engines), the weak one detail (ticks, buzz): the table says so
  assert.ok(EFFECTS.hullHit.low > EFFECTS.hullHit.high && EFFECTS.boom.low > EFFECTS.boom.high && EFFECTS.cannon.low > EFFECTS.cannon.high);
  assert.ok(EFFECTS.gateTick.high > EFFECTS.gateTick.low && EFFECTS.shieldHit.high > EFFECTS.shieldHit.low && EFFECTS.seam.high > EFFECTS.seam.low);
  assert.ok(EFFECTS.racerEngine.low[0] > EFFECTS.racerEngine.high[0] && EFFECTS.speedBuzz.high[0] > EFFECTS.speedBuzz.low[0]);
  // the triggers carry throttle, boost and brake
  assert.ok(EFFECTS.racerEngine.rt && EFFECTS.boostRumble.rt && EFFECTS.brake.lt);
});

test('the mixer sums a layer and one-shots, and clamps each motor to 1', () => {
  const r = rig(), { h, step } = mixer(r);
  for (let i = 0; i < 60; i++) { h.layer('engine', 0.5); step(); }
  near(h.state.raw.low, 0.3 * Math.pow(0.5, 1.2) + 0.0, 0.01); // (the layer alone: its gain times x to the curve)
  near(h.state.raw.high, 0.03 * 0.5, 0.01);
  // two shots on top: the sum is clamped, never past 1
  h.fire('hullHit', 1); h.fire('boom', 1); h.fire('crash', 1);
  h.layer('engine', 0.5);
  const o = step();
  for (const m of ['low', 'high', 'lt', 'rt']) assert.ok(h.state.raw[m] <= 1 && h.state.raw[m] >= 0, m);
  assert.equal(h.state.raw.low, 1, 'the heavy ones add up to the clamp');
  assert.ok(o.low <= 1 && o.high <= 1);
  // two quiet shots add up exactly
  const a = mixer(rig()), b = mixer(rig()), c = mixer(rig());
  a.h.fire('zap', 1); b.h.fire('needle', 1); c.h.fire('zap', 1); c.h.fire('needle', 1);
  a.step(0.0005); b.step(0.0005); c.step(0.0005);
  near(c.h.state.raw.high, a.h.state.raw.high + b.h.state.raw.high, 0.02);
});

test('the pad: weight in the strong motor, texture in the weak one, the triggers only where it has them and the setting says so', () => {
  const r = rig({ effects: ['dual-rumble'] }), { h, step } = mixer(r);
  h.fire('boostKick', 1); step();
  const c = r.calls.find((x) => x.type === 'dual-rumble');
  assert.ok(c && c.strongMagnitude > c.weakMagnitude, 'the kick is mostly strong motor');
  assert.equal(c.startDelay, 0);
  assert.ok(!r.calls.some((x) => x.type === 'trigger-rumble'), 'no trigger motors here');
  // an Xbox pad on Windows: trigger-rumble, with all four
  const x = rig({ effects: ['dual-rumble', 'trigger-rumble'] }), m = mixer(x);
  m.h.fire('boostKick', 1); m.step();
  const t = x.calls.find((q) => q.type === 'trigger-rumble');
  assert.ok(t && t.rightTrigger > 0.3 && t.leftTrigger === 0 && t.strongMagnitude > 0.3, JSON.stringify(t));
  // TRIGGER RUMBLE off: the same pad, plain dual-rumble
  const y = rig({ effects: ['dual-rumble', 'trigger-rumble'] }), n = mixer(y);
  n.h.setTriggers(false); n.h.fire('boostKick', 1); n.step();
  assert.ok(y.calls.length && y.calls.every((q) => q.type === 'dual-rumble'));
  assert.deepEqual([createGamepadRumble(x.nav).caps().trigger, createGamepadRumble(r.nav).caps().trigger], [true, false]);
});

test('a continuous layer is refreshed in short slices: each ends by itself, they never pile up, and nothing is sent when it is quiet', () => {
  const r = rig(), { h, step } = mixer(r);
  const active = (t) => r.calls.filter((c) => c.duration && c.at * 1000 + c.duration > t * 1000 && c.at <= t).length;
  let most = 0, frames = 0;
  for (; r.t < 2; frames++) { h.layer('racerEngine', 0.8); step(); most = Math.max(most, active(r.t)); }
  const sends = r.calls.filter((c) => c.type === 'dual-rumble');
  assert.ok(sends.length >= 2000 / (TUNE.refreshMs + 17) - 2 && sends.length <= 2000 / TUNE.refreshMs + 3, `${sends.length} slices in 2 s`);
  for (const c of sends) assert.ok(c.duration <= TUNE.sliceMs, `slice ${c.duration} ms`);
  for (let i = 1; i < sends.length; i++) assert.ok((sends[i].at - sends[i - 1].at) * 1000 >= TUNE.minGapMs - 1, 'never twice within a frame');
  assert.ok(most <= Math.ceil(TUNE.sliceMs / TUNE.refreshMs) + 1, `${most} effects alive at once`);
  // the intensity tracks the game: a change shows in the very next slice
  const before = sends.length;
  h.layer('racerEngine', 0.1); step(); h.layer('racerEngine', 0.1); step(); h.layer('racerEngine', 0.1); step();
  const last = r.calls.filter((c) => c.type === 'dual-rumble').at(-1);
  assert.ok(r.calls.filter((c) => c.type === 'dual-rumble').length > before && last.strongMagnitude < sends.at(-1).strongMagnitude, 'it follows it down at once');
  // the game stops saying so: it eases off, a zero is sent, then nothing at all
  for (let i = 0; i < 60; i++) step();
  const quiet = r.calls.length;
  for (let i = 0; i < 120; i++) step();
  assert.equal(r.calls.length, quiet, 'idle: nothing sent');
  const lastCall = r.calls.at(-1);
  assert.ok(lastCall.type === 'dual-rumble' && lastCall.strongMagnitude === 0 && lastCall.weakMagnitude === 0, 'the last thing sent is a zero');
  // a game that freezes: the slice ends by itself within the slice's own length
  const f = rig(), g = mixer(f);
  g.h.layer('racerEngine', 1); g.step();
  assert.ok(f.calls[0].duration <= TUNE.sliceMs);
});

test('a one-shot has its envelope: attack, hold, decay; a short tick is not missed between frames', () => {
  const d = { attack: 0.1, hold: 0.2, decay: 0.4, curve: 2 };
  assert.equal(envAt(d, -0.1), 0); assert.equal(envAt(d, 0), 0);
  near(envAt(d, 0.05), 0.5, 1e-9); assert.equal(envAt(d, 0.1), 1); assert.equal(envAt(d, 0.25), 1);
  near(envAt(d, 0.3 + 0.2), 0.25, 1e-9); // (halfway down the decay, squared)
  assert.equal(envAt(d, 0.71), 0); assert.equal(envAt(d, 5), 0);
  // a tick 2 ms up and 22 ms down, sampled at 60 Hz: the peak between two samples is seen
  const tick = { attack: 0.002, hold: 0, decay: 0.022, curve: 2 };
  assert.ok(envPeak(tick, 0, 0.016) > 0.99);
  assert.ok(envPeak(tick, 0.016, 0.032) > 0 && envPeak(tick, 0.03, 0.05) === 0);
  // through the mixer: it starts at once, falls away and is gone
  const r = rig(), { h, step } = mixer(r);
  h.fire('gateTick', 1);
  const seen = [];
  for (let i = 0; i < 12; i++) { step(); seen.push(h.state.raw.high); }
  assert.ok(seen[0] > 0.6, `the first frame has it: ${seen[0]}`);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] <= seen[i - 1] + 1e-9, 'it only falls');
  assert.equal(seen.at(-1), 0); assert.equal(h.state.shots.length, 0);
  // a delayed one starts after its delay, and the double ones (a clamp's two clanks) come twice
  const d2 = mixer(rig()); d2.h.fire('clamp', 1);
  const peaks = []; let prev = 0, rising = 0;
  for (let i = 0; i < 40; i++) { d2.step(); const v = d2.h.state.raw.low; if (v > prev + 0.05) rising++; prev = v; peaks.push(v); }
  assert.ok(rising >= 2, 'two clanks');
});

test('priority and ducking: a heavy one-shot pulls the layers and the quieter shots down while it rings', () => {
  const alone = mixer(rig()), over = mixer(rig());
  for (let i = 0; i < 40; i++) { alone.h.layer('engine', 1); over.h.layer('engine', 1); alone.step(); over.step(); }
  const base = alone.h.state.raw.low;
  over.h.fire('crash', 1); over.h.layer('engine', 1); over.step(0.01);
  // (the crash's low is 1 on its own: with the layer it would be more, ducked it is exactly the crash)
  assert.equal(over.h.state.raw.low, 1);
  const tick = mixer(rig()), tickUnder = mixer(rig());
  tick.h.fire('gateTick', 1); tickUnder.h.fire('gateTick', 1); tickUnder.h.fire('crash', 1);
  tick.step(0.002); tickUnder.step(0.002);
  const a = tick.h.state.raw.high; // (high: the crash adds 1 to it: take the tick's own part out)
  const crashOnly = mixer(rig()); crashOnly.h.fire('crash', 1); crashOnly.step(0.002);
  assert.ok(tickUnder.h.state.raw.high - crashOnly.h.state.raw.high < a - 0.05, 'the tick is quieter under a crash');
  assert.ok(base > 0.2);
  // a layer comes back after the shot is gone
  for (let i = 0; i < 90; i++) { over.h.layer('engine', 1); over.step(); }
  near(over.h.state.raw.low, base, 0.02);
});

test('too many shots at once: the weakest, lowest priority one goes, the heavy ones stay', () => {
  const { h, step } = mixer(rig());
  h.fire('crash', 1);
  for (let i = 0; i < TUNE.maxShots + 5; i++) h.fire('seam', 0.5, { delay: 0.01 * (i + 1) });
  assert.ok(h.state.shots.length <= TUNE.maxShots);
  assert.ok(h.state.shots.some((s) => s.id === 'crash'));
  step();
});

test('everything stops on pause, on blur or a hidden tab, on the pad being unplugged, and on the end of the game', () => {
  const stopped = (r) => r.calls.some((c) => c.type === 'reset');
  // pause and the menus
  let r = rig(), { h, step } = mixer(r);
  for (let i = 0; i < 20; i++) { h.layer('racerEngine', 1); step(); }
  h.fire('boom', 1);
  h.hold(true);
  assert.ok(stopped(r), 'the motors are told to stop at once');
  assert.deepEqual(h.active(), { layers: [], shots: 0 });
  const n = r.calls.length;
  h.layer('racerEngine', 1); assert.equal(h.fire('boom', 1), false, 'a held mixer takes nothing');
  for (let i = 0; i < 30; i++) step();
  assert.equal(r.calls.length, n, 'and sends nothing');
  h.hold(false); h.layer('racerEngine', 1); step(); step(); step();
  assert.ok(r.calls.length > n, 'and plays again when let go');
  // blur, a hidden tab, leaving
  const listeners = {}, doc = { hidden: false, addEventListener: (e, f) => { listeners[`doc:${e}`] = f; }, removeEventListener() {} };
  const win = { document: doc, addEventListener: (e, f) => { listeners[e] = f; }, removeEventListener() {} };
  for (const [ev, off, on] of [['blur', () => listeners.blur(), () => listeners.focus()], ['pagehide', () => listeners.pagehide(), () => listeners.focus()], ['hidden', () => { doc.hidden = true; listeners['doc:visibilitychange'](); }, () => { doc.hidden = false; listeners['doc:visibilitychange'](); }]]) {
    r = rig(); ({ h, step } = mixer(r));
    const detach = h.attach(win);
    for (let i = 0; i < 20; i++) { h.layer('racerEngine', 1); step(); }
    const before = r.calls.length; off();
    assert.ok(stopped(r), `${ev}: stopped`); assert.equal(h.fire('boom', 1), false, `${ev}: nothing starts while away`);
    for (let i = 0; i < 20; i++) { h.layer('racerEngine', 1); step(); }
    assert.equal(r.calls.length, before + 1, `${ev}: and nothing is sent`);
    on(); h.layer('racerEngine', 1); step(); step(); step();
    assert.ok(r.calls.length > before + 1, `${ev}: back again`);
    detach();
  }
  // the pad pulled out
  r = rig(); ({ h, step } = mixer(r));
  h.attach(win);
  for (let i = 0; i < 20; i++) { h.layer('racerEngine', 1); step(); }
  r.pads = []; listeners.gamepaddisconnected();
  assert.deepEqual(h.active(), { layers: [], shots: 0 });
  assert.doesNotThrow(() => { for (let i = 0; i < 30; i++) { h.layer('racerEngine', 1); step(); } h.fire('boom', 1); step(); });
  // the game over: stopAll, and OFF
  r = rig(); ({ h, step } = mixer(r));
  h.fire('hullHit', 1); step(); h.stopAll();
  assert.ok(stopped(r)); assert.deepEqual(h.active(), { layers: [], shots: 0 });
  h.stopAll(); assert.equal(r.calls.filter((c) => c.type === 'reset').length, 1, 'stopping what is stopped asks nothing of the pad again');
});

test('no actuator, no pad, no API: nothing throws, nothing plays', () => {
  const cases = [rig({ actuator: false }), rig({ connected: false }), { nav: {}, calls: [] }, { nav: null, calls: [] }, { nav: { getGamepads() { throw new Error('blocked'); } }, calls: [] }, { nav: { getGamepads: () => [null, undefined] }, calls: [] }];
  for (const r of cases) {
    const be = createGamepadRumble(r.nav, { clock: () => 0 });
    assert.deepEqual(be.caps(), { available: false, mode: 'none', dual: false, trigger: false, pulse: false, id: be.caps().id });
    assert.equal(be.play({ strong: 1, weak: 1 }), 'none');
    assert.doesNotThrow(() => be.stop());
    const h = createHaptics({ backend: be }); h.setLevel('HIGH');
    assert.doesNotThrow(() => { h.layer('engine', 1); h.fire('boom', 1); for (let i = 0; i < 20; i++) h.step(0.016); h.stopAll(); h.test(); });
    assert.equal(h.status(), 'NO PAD');
    assert.deepEqual(h.test(), { ok: false, why: 'no pad' });
    assert.equal(r.calls.length, 0);
  }
  // no backend at all (a platform that has none), and a backend that throws
  const none = createHaptics({ backend: () => undefined }); none.setLevel('HIGH');
  assert.doesNotThrow(() => { none.fire('boom', 1); none.step(0.016); none.stopAll(); });
  const bad = createHaptics({ backend: () => ({ caps() { throw new Error('x'); }, play() { throw new Error('x'); }, stop() { throw new Error('x'); } }) }); bad.setLevel('HIGH');
  assert.doesNotThrow(() => { bad.fire('boom', 1); bad.step(0.016); bad.step(0.016); bad.stopAll(); });
  // a pad whose playEffect rejects and one that throws: no unhandled rejection, no throw
  const rej = rig(); rej.pad.vibrationActuator.playEffect = () => Promise.reject(new Error('no'));
  const m = mixer(rej); m.h.fire('boom', 1); assert.doesNotThrow(() => m.step());
  const thr = rig(); thr.pad.vibrationActuator.playEffect = () => { throw new Error('gone'); };
  const q = mixer(thr); q.h.fire('boom', 1); assert.doesNotThrow(() => q.step());
  // the platform has it, and a platform without one is fine
  assert.equal(typeof createWebPlatform({ navigator: {} }).rumble.caps, 'function');
  assert.equal(createWebPlatform({ navigator: {} }).rumble.caps().available, false);
});

test('Firefox: the older pulse, one strength, the stronger of the two motors', () => {
  const r = rig({ actuator: false, pulse: true }), { h, step } = mixer(r);
  const caps = r.backend.caps();
  assert.deepEqual([caps.available, caps.mode, caps.dual, caps.pulse], [true, 'pulse', false, true]);
  h.fire('hullHit', 1); step();
  const p = r.calls.find((c) => c.type === 'pulse');
  assert.ok(p && p.v > 0.5 && p.ms <= TUNE.sliceMs, JSON.stringify(p));
  h.stopAll();
  assert.ok(r.calls.some((c) => c.type === 'pulse' && c.v === 0), 'stopped with a zero pulse');
  assert.equal(h.status(), 'READY, BASIC');
});

test('the setting scales the whole mix: OFF is silence, LOW, MEDIUM and HIGH are 0.45, 0.75 and 1 of it; MEDIUM by default', () => {
  assert.deepEqual(LEVELS, ['OFF', 'LOW', 'MEDIUM', 'HIGH']); assert.deepEqual(LEVEL_SCALE, [0, 0.45, 0.75, 1]); assert.equal(DEFAULT_LEVEL, 2);
  assert.equal(createHaptics({ backend: () => null }).level, 2, 'a mixer starts at MEDIUM');
  const out = {};
  for (let lv = 0; lv < 4; lv++) {
    const r = rig(), h = createHaptics({ backend: r.backend, rng: () => 0 });
    h.setLevel(lv);
    const took = h.fire('knock', 1);
    for (let i = 0; i < 3; i++) { h.layer('engine', 1); r.t += 0.016; h.step(0.016); }
    out[lv] = { took, ...h.state.scaled, calls: r.calls.length };
  }
  assert.equal(out[0].took, false); assert.equal(out[0].low, 0); assert.equal(out[0].calls, 0, 'OFF sends nothing at all');
  for (const lv of [1, 2, 3]) { assert.equal(out[lv].took, true); near(out[lv].low / out[3].low, LEVEL_SCALE[lv], 1e-9); near(out[lv].high / out[3].high, LEVEL_SCALE[lv], 1e-9); }
  assert.ok(out[1].low < out[2].low && out[2].low < out[3].low);
  // the words and numbers both set it; nonsense falls back to the default
  const h = createHaptics({ backend: () => null });
  h.setLevel('low'); assert.equal(h.level, 1); h.setLevel(3); assert.equal(h.level, 3); h.setLevel('loud'); assert.equal(h.level, 2); h.setLevel(9); assert.equal(h.level, 2);
  // the motors' shaping: a small value is off, anything else from the pad's floor up
  assert.equal(shape(0.01, TUNE.motor.low), 0); assert.ok(shape(0.03, TUNE.motor.low) >= TUNE.motor.low.floor); assert.equal(shape(1, TUNE.motor.low), 1);
  // the extras: footsteps on by default, menu ticks off
  const e = mixer(rig());
  assert.equal(e.h.fire('step', 1), true); assert.equal(e.h.fire('ui', 1), false);
  e.h.configure({ footsteps: false, ui: true }); assert.equal(e.h.fire('step', 1), false); assert.equal(e.h.cueSound('ui', {}), true);
});

test('the settings are kept: CONTROLLER RUMBLE (OFF, LOW, MEDIUM, HIGH) and TRIGGER RUMBLE, in the controls\' own storage', async () => {
  const { haptics } = await import('../src/ui/haptics.js');
  const store = new MemoryStorage();
  loadControls(store);
  assert.equal(controls.rumble, 2, 'MEDIUM by default'); assert.equal(controls.triggerRumble, true);
  assert.equal(haptics.level, 2); assert.equal(haptics.triggers, true);
  assert.equal(stepRumble(1), 3); assert.equal(haptics.level, 3, 'the mixer follows');
  assert.equal(stepRumble(1), 0); assert.equal(stepRumble(-1), 3);
  assert.equal(toggleTriggerRumble(), false); assert.equal(haptics.triggers, false);
  loadControls(store); // (a new visit)
  assert.equal(controls.rumble, 3); assert.equal(controls.triggerRumble, false); assert.equal(haptics.level, 3);
  // a store with nonsense, or from before there was any, gives the defaults
  const old = new MemoryStorage(); old.setItem('terrarium.controls', JSON.stringify({ v: 2, rumble: 9, triggerRumble: 'x' }));
  loadControls(old); assert.equal(controls.rumble, 2); assert.equal(controls.triggerRumble, true);
  loadControls(new MemoryStorage());
});

test('TEST RUMBLE: the motors in turn, the triggers only on a pad that has them; it plays under the pause, and not at OFF or with no pad', () => {
  const r = rig({ effects: ['dual-rumble', 'trigger-rumble'] }), { h, step } = mixer(r);
  h.hold(true); // (the options screen)
  assert.deepEqual(h.test(), { ok: true, why: 'trigger' });
  const seen = new Set();
  for (let i = 0; i < 240; i++) {
    step();
    const o = h.state.out;
    if (o.low > 0 && !o.high) seen.add('low'); if (o.high > 0 && !o.low) seen.add('high'); if (o.low > 0 && o.high > 0) seen.add('both'); if (o.lt > 0 && o.rt > 0) seen.add('triggers');
  }
  assert.deepEqual([...seen].sort(), ['both', 'high', 'low', 'triggers']);
  assert.equal(h.fire('boom', 1), false, 'the game stays held');
  const plain = rig(), p = mixer(plain);
  p.h.test(); for (let i = 0; i < 240; i++) p.step();
  assert.ok(plain.calls.every((c) => c.type !== 'trigger-rumble') && plain.calls.some((c) => c.type === 'dual-rumble'));
  const off = mixer(rig()); off.h.setLevel('OFF'); assert.deepEqual(off.h.test(), { ok: false, why: 'off' }); assert.equal(off.h.status(), 'OFF');
  assert.deepEqual(mixer(rig({ actuator: false })).h.test(), { ok: false, why: 'no pad' });
});

test('a sound the game plays is felt: guns by their kind, hits by shield or hull, an explosion by its size and distance', () => {
  const r = rig(), { h, step } = mixer(r);
  const feel = (name, o) => { const x = mixer(rig()); x.h.cueSound(name, o); x.step(0.004); return { ...x.h.state.raw }; };
  const mc = feel('mc'), cannon = feel('cannon');
  assert.ok(cannon.low > mc.low * 1.5, 'a cannon punches harder than a multi-cannon round');
  const sh = feel('shieldHit'), hull = feel('hullHit');
  assert.ok(sh.high > sh.low && hull.low > hull.high && hull.low > sh.low, 'the shield crackles, the hull thumps');
  assert.ok(feel('boom', { k: 1, size: 160 }).low > feel('boom', { k: 1, size: 40 }).low || feel('boom', { k: 1, size: 160 }).low === 1);
  assert.ok(feel('boom', { k: 1, size: 40 }).low > feel('boom', { k: 0.3, size: 40 }).low, 'a farther one is softer');
  assert.equal(h.cueSound('beep', {}), false, 'a sound with no effect is left alone');
  assert.equal(h.cueSound('boom', { k: 0, size: 160 }), true); step();
  assert.equal(r.calls.length, 0, 'out of range: nothing');
});
