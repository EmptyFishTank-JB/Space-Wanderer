import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultArrangement, validateArrangement, exportArrangement, importArrangement, noteHz, timeline, loopLength, locate,
  sectionStart, droneKnots, droneLevelsAt, lapVoices, voicesBetween, voiceEnvelope, envelopeFrom, autoPan, summarize,
  setSectionEnabled, setPartEnabled, setPartLevel, setPartEverywhere, setVoiceEnabled, moveSection, removeSection, removePart,
  duplicateSection, setMaster, setTone, setSectionLength, isDefault, ORIGINAL_SECONDS, PART_ORDER, PARTS,
} from '../src/audio/sirens-arrangement.js';
import { SirensScore } from '../src/audio/sirens-score.js';

const D = defaultArrangement;
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test('the default arrangement is valid and follows the recording section by section', () => {
  const a = D();
  assert.deepEqual(validateArrangement(a), { ok: true, errors: [] });
  assert.equal(loopLength(a), ORIGINAL_SECONDS); // 3 min 15 s
  // the sections tile the recording with no gap and no overlap
  let t = 0;
  for (const s of a.sections) { assert.equal(s.from, t, `${s.id} begins where the one before ends`); t += s.length; }
  assert.equal(t, 195);
  // the landmarks measured from the recording
  const at = (id) => a.sections.find((s) => s.id === id).from;
  assert.equal(at('first-call'), 16); assert.equal(at('second-call'), 32); assert.equal(at('lament-f'), 57); assert.equal(at('great-call'), 90);
  assert.equal(at('wail'), 105); assert.equal(at('swarm'), 120); assert.equal(at('abyss'), 147); assert.equal(at('release'), 155); assert.equal(at('return'), 171);
});

test('the sirens call about every 12 to 15 seconds, and the release is the loudest', () => {
  const a = D();
  const onsets = [];
  let loudest = null;
  for (const s of a.sections) for (const p of s.parts) {
    if (!['calls', 'release'].includes(p.id)) continue;
    for (const v of p.voices) { if (v.amp > 0.08 && !(v.note === 'C5')) onsets.push(s.from + v.at); if (!loudest || v.amp > loudest.amp) loudest = { ...v, section: s.id }; }
  }
  onsets.sort((x, y) => x - y);
  assert.deepEqual(onsets.map((x) => Math.round(x)), [20, 32, 62, 75, 90, 136, 155]);
  assert.equal(loudest.section, 'release'); assert.equal(loudest.note, 'G4');
});

test('notes: names to Hz', () => {
  assert.ok(Math.abs(noteHz('A4') - 440) < 1e-9);
  assert.ok(Math.abs(noteHz('D1') - 36.708) < 0.01);
  assert.ok(Math.abs(noteHz('G0') - 24.5) < 0.01);
  assert.equal(noteHz('Bb2'), noteHz('A#2'));
  assert.equal(noteHz(123), 123);
  assert.throws(() => noteHz('H4')); assert.throws(() => noteHz('G')); assert.throws(() => noteHz(-3));
});

test('the timeline follows the list, skips what is off, and wraps', () => {
  let a = D();
  assert.equal(timeline(a).length, 15);
  assert.deepEqual(locate(a, 0), { id: 'intro', index: 0, offset: 0, time: 0 });
  assert.equal(locate(a, 157).id, 'release');
  assert.equal(locate(a, 195 + 21).id, 'first-call'); // second lap
  assert.equal(locate(a, -1).id, 'return'); // before the start wraps to the end
  a = setSectionEnabled(a, 'surrender', false);
  assert.equal(loopLength(a), 188);
  assert.equal(sectionStart(a, 'surrender'), null);
  assert.equal(sectionStart(a, 'return'), 164);
  a = moveSection(a, 'return', 0);
  assert.equal(timeline(a)[0].id, 'return');
  assert.equal(sectionStart(a, 'intro'), 24);
  assert.equal(loopLength(setSectionLength(a, 'intro', 10)), 190);
  assert.equal(locate(removeSection(D(), 'intro'), 0).id, 'far-glass');
  assert.equal(locate(setSectionEnabled(setSectionEnabled(D(), 'intro', false), 'far-glass', false), 0).id, 'first-call');
  let none = D();
  for (const s of none.sections) none = setSectionEnabled(none, s.id, false);
  assert.equal(locate(none, 5), null);
  assert.equal(loopLength(none), 0);
  assert.deepEqual(voicesBetween(none, 0, 50), []);
});

test('the loop is seamless: the drone ends where it begins and never falls silent', () => {
  const check = (a, label) => {
    const k = droneKnots(a), L = k.length;
    for (const [n, pts] of Object.entries(k.notes)) {
      assert.ok(Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 1e-9, `${label}: ${n} is the same level at both ends of the lap`);
      assert.equal(pts[0][0], 0); assert.equal(pts[pts.length - 1][0], L);
      for (let i = 1; i < pts.length; i++) assert.ok(pts[i][0] >= pts[i - 1][0], `${label}: ${n} knots run forward in time`);
    }
    let low = Infinity;
    for (let t = 0; t < L; t += 0.25) low = Math.min(low, sum(droneLevelsAt(a, t, k)));
    assert.ok(low > 0.05, `${label}: the drone's quietest moment is ${low.toFixed(3)}`);
    // no jump across the loop point
    const before = droneLevelsAt(a, L - 0.001, k), after = droneLevelsAt(a, 0.001, k);
    for (const n of Object.keys(before)) assert.ok(Math.abs(before[n] - after[n]) < 0.002, `${label}: ${n} jumps at the loop point`);
  };
  check(D(), 'default');
  // every section moved to the front, or taken out, still closes
  for (const s of D().sections) {
    check(moveSection(D(), s.id, 0), `${s.id} first`);
    check(moveSection(D(), s.id, 99), `${s.id} last`);
    if (s.id !== 'intro') check(removeSection(D(), s.id), `without ${s.id}`);
  }
  // the default's D1 level at the wrap equals the intro's start: no dip
  const k = droneKnots(D());
  assert.ok(droneLevelsAt(D(), 194.99, k).D1 > 0.15 && droneLevelsAt(D(), 0, k).D1 > 0.15);
});

test('the drone follows the recording: D, then F and A, C, G0, and D again', () => {
  const a = D(), k = droneKnots(a), at = (t) => droneLevelsAt(a, t, k);
  assert.ok(at(10).D1 > 0.15 && at(10).A1 < 0.05 && at(10).F1 === 0);
  assert.ok(at(25).A1 > 0.15); // the fifth joins at 16
  assert.ok(at(42).F1 > 0.15 && at(42).D1 > 0.15); // D minor
  assert.ok(at(63).F1 > 0.12 && at(63).D1 === 0 && at(63).A1 === 0); // F alone
  assert.ok(at(100).D1 > 0.15 && at(100).Bb2 > 0.01);
  assert.ok(at(140).C1 > 0.1 && at(140).D1 < 0.01); // D gone, C below
  assert.ok(at(160).G0 > 0.1 && at(160).C1 < 0.02);
  assert.ok(at(180).D1 > 0.15 && at(180).G0 > 0.1);
  assert.ok(at(194).D1 > 0.15 && at(194).G0 < 0.02);
});

test('a section with its drone off lets the chord go; with no drone part it holds', () => {
  let a = setPartEnabled(D(), 'lament-f', 'drone', false);
  const k = droneKnots(a);
  assert.ok(droneLevelsAt(a, 60, k).F1 < 0.1 && droneLevelsAt(a, 70, k).F1 === 0);
  a = removePart(D(), 'lament-f', 'drone');
  assert.ok(droneLevelsAt(a, 66, droneKnots(a)).F1 > 0.1); // nothing told it to stop
  a = setPartLevel(D(), 'first-call', 'drone', 0.5);
  assert.ok(Math.abs(droneLevelsAt(a, 20, droneKnots(a)).D1 - 0.095) < 0.01);
});

test('tones across the loop: a window that spans the wrap sees both laps, each tone once', () => {
  const a = D(), laps = lapVoices(a);
  assert.ok(laps.length > 60);
  assert.ok(laps.every((e, i) => i === 0 || laps[i - 1].t0 <= e.t0));
  const w = voicesBetween(a, 180, 215);
  assert.ok(w.some((e) => e.lap === 0 && e.section === 'return'));
  assert.ok(w.some((e) => e.lap === 1 && e.section === 'far-glass')); // 203 = 195 + 8
  assert.equal(new Set(w.map((e) => e.id)).size, w.length);
  assert.ok(w.every((e) => e.t0 < 215 && e.t1 > 180));
  // asked again in pieces, the same tones are found, no more, no fewer
  const ids = new Set();
  for (let t = 0; t < 400; t += 7) for (const e of voicesBetween(a, t, t + 7)) ids.add(e.id);
  const whole = voicesBetween(a, 0, 407).map((e) => e.id);
  assert.deepEqual([...ids].sort(), [...new Set(whole)].sort());
  // one that began before the window is marked as started
  const g = voicesBetween(a, 21, 22).find((e) => e.key === 'first-call/calls/0');
  assert.ok(g && g.started && g.hz > 391 && g.hz < 393);
});

test('switching parts off changes what plays; levels scale; single tones can go', () => {
  const a = D(), base = summarize(a);
  assert.equal(base.sectionsOn, 15);
  const n = (arr, part) => lapVoices(arr).filter((e) => e.part === part).length;
  assert.equal(n(a, 'wail'), 2);
  const b = setPartEverywhere(a, 'wail', false);
  assert.equal(n(b, 'wail'), 0); assert.equal(summarize(b).parts.wail.on, 0); assert.equal(summarize(b).parts.wail.total, 2);
  assert.equal(n(b, 'calls'), n(a, 'calls'));
  assert.equal(lapVoices(setPartEnabled(a, 'swarm', 'swarm', false)).filter((e) => e.section === 'swarm' && e.part === 'swarm').length, 0);
  assert.equal(lapVoices(setSectionEnabled(a, 'release', false)).filter((e) => e.section === 'release').length, 0);
  const c = setPartLevel(a, 'release', 'release', 0.5), g = lapVoices(c).find((e) => e.key === 'release/release/0');
  assert.ok(Math.abs(g.peak - 0.1282) < 0.001);
  assert.equal(lapVoices(setPartLevel(a, 'release', 'release', 0)).filter((e) => e.section === 'release').length, 0);
  const d = setVoiceEnabled(a, 'release', 'release', 0, false);
  assert.equal(n(d, 'release'), 3); assert.equal(summarize(d).parts.release.on, 3);
  assert.equal(n(setVoiceEnabled(d, 'release', 'release', 0, true), 'release'), 4);
  assert.throws(() => setPartEnabled(a, 'nope', 'drone', false)); assert.throws(() => setVoiceEnabled(a, 'release', 'release', 9, false));
  // an edit never touches the original
  assert.equal(isDefault(a), true); assert.equal(isDefault(b), false);
  assert.equal(setMaster(a, 9).master, 1.5); assert.equal(setTone(a, 'lowpassHz', 1000).tone.lowpassHz, 1000);
  assert.throws(() => setTone(a, 'nope', 1));
  const dup = duplicateSection(a, 'great-call');
  assert.equal(dup.sections.length, 16); assert.equal(dup.sections[8].id, 'great-call-2'); assert.equal(loopLength(dup), 210);
  assert.deepEqual(validateArrangement(dup), { ok: true, errors: [] });
});

test('every part kind in the default has a label, and the parts are ordered', () => {
  const used = new Set();
  for (const s of D().sections) for (const p of s.parts) used.add(p.id);
  for (const id of used) assert.ok(PARTS[id], `${id} has a label`);
  assert.deepEqual(PART_ORDER, ['drone', 'calls', 'glass', 'murmur', 'swarm', 'wail', 'release']);
});

test('envelopes are straight-line swells, and can be picked up part-way', () => {
  assert.deepEqual(voiceEnvelope({ attack: 1.2, dur: 6.1, amp: 0.2 }), [[0, 0], [1.2, 0.2], [6.1, 0]]);
  assert.deepEqual(voiceEnvelope({ attack: 9, dur: 2, amp: 0.2 })[1][0] < 2, true); // an attack longer than the tone is held inside it
  const e = [[0, 0], [1, 1], [5, 0]];
  assert.deepEqual(envelopeFrom(e, 0), e);
  assert.deepEqual(envelopeFrom(e, 0.5), [[0, 0.5], [0.5, 1], [4.5, 0]]);
  assert.deepEqual(envelopeFrom(e, 3), [[0, 0.5], [2, 0]]);
  assert.deepEqual(envelopeFrom(e, 6), [[0, 0]]);
});

test('mono-safe: no tone is panned hard, none has a negative level', () => {
  for (const e of lapVoices(D())) {
    assert.ok(Math.abs(e.pan) <= 0.35 + 1e-9, `${e.key} pan ${e.pan}`);
    assert.ok(e.peak >= 0 && e.peak < 0.3);
  }
  assert.equal(autoPan({ note: 'A4', at: 3, pan: 2 }), 1); // a chosen pan is clamped, not inverted
  assert.ok(autoPan({ note: 'A4', at: 3, pan: -2 }) === -1);
});

test('checking and exchanging an arrangement', () => {
  const edited = setPartEverywhere(moveSection(setSectionEnabled(D(), 'surrender', false), 'return', 3), 'wail', false);
  const text = exportArrangement(edited);
  const back = importArrangement(text);
  assert.equal(back.ok, true);
  assert.deepEqual(back.arrangement, edited); // the round trip is exact
  assert.deepEqual(importArrangement(edited).arrangement, edited); // an object works as well
  assert.equal(importArrangement('{nope').ok, false);
  const bad = (f) => { const a = D(); f(a); return validateArrangement(a); };
  assert.equal(bad((a) => { a.version = 9; }).ok, false);
  assert.equal(bad((a) => { a.format = 'x'; }).ok, false);
  assert.equal(bad((a) => { a.master = -1; }).ok, false);
  assert.equal(bad((a) => { a.sections[1].id = a.sections[0].id; }).ok, false);
  assert.equal(bad((a) => { a.sections[2].parts[1].voices[0].note = 'Q9'; }).ok, false);
  assert.equal(bad((a) => { a.sections[2].parts[1].voices[0].dur = 0; }).ok, false);
  assert.equal(bad((a) => { a.sections[2].parts[0].steps[0].levels.D1 = 3; }).ok, false);
  assert.equal(bad((a) => { a.sections[2].parts[1].level = 9; }).ok, false);
  assert.equal(bad((a) => { a.sections = []; }).ok, false);
  assert.equal(bad((a) => { a.sections[0].parts.push(a.sections[0].parts[0]); }).ok, false);
  assert.equal(validateArrangement(null).ok, false);
  assert.match(importArrangement({ ...D(), version: 4 }).errors[0], /version/);
});

// ───────── the score, on a stand-in audio context ─────────
function mockCtx() {
  const ctx = { currentTime: 0, sampleRate: 4000, destination: {}, oscs: [], gains: [] };
  const param = () => ({ value: 0, setValueAtTime() { return this; }, linearRampToValueAtTime() { return this; }, exponentialRampToValueAtTime() { return this; }, setTargetAtTime() { return this; }, cancelScheduledValues() { return this; } });
  const node = (x = {}) => { const n = { connect(t) { return t || n; }, disconnect() {}, ...x }; return n; };
  ctx.createGain = () => { const n = node({ gain: param() }); ctx.gains.push(n); return n; };
  ctx.createOscillator = () => { const n = node({ frequency: param(), detune: param(), type: 'sine', start(t) { n.startedAt = t; }, stop(t) { n.stoppedAt = t; } }); ctx.oscs.push(n); return n; };
  ctx.createBiquadFilter = () => node({ frequency: param(), Q: param(), type: '' });
  ctx.createStereoPanner = () => node({ pan: { value: 0 } });
  ctx.createConvolver = () => node({ buffer: null });
  ctx.createBuffer = (c, n) => ({ getChannelData: () => new Float32Array(n) });
  return ctx;
}
const run = (fn, arr = D(), opts = { tickMs: 1e9 }) => { const ctx = mockCtx(), out = { connect() {} }; const s = new SirensScore(ctx, out, arr, opts); s.record = []; try { return fn(s, ctx); } finally { s.dispose(); } };

test('the score looks ahead on the audio clock, never further than its window, and tops up as the clock moves', () => {
  run((s, ctx) => {
    s.setActive(true);
    assert.equal(s.active, true);
    const first = s.record.length;
    assert.ok(first > 0 && first < 8, `a few tones to begin with (${first})`);
    assert.ok(s.record.every((r) => r.when <= 0.05 + s.lookahead + 1e-6), 'nothing scheduled beyond the look-ahead');
    // the timer is not what keeps time: jump the clock a long way, one top-up catches up
    ctx.currentTime = 100;
    s.pump();
    const late = s.record.filter((r) => r.when > 90);
    assert.ok(late.length > 0);
    assert.ok(s.record.every((r) => r.when <= 100 + s.lookahead + 1e-6));
    // tones that were over in the gap were skipped, those under way began part-way in
    const mid = s.record.find((r) => r.skip > 0);
    assert.ok(mid, 'a tone already under way starts part-way in');
    assert.ok(!s.record.some((r) => r.id.endsWith('first-call/calls/0') && r.id.startsWith('0:')), 'the first call (over by 100 s) was not played late');
  }, D(), { tickMs: 1e9, lookahead: 20 });
});

test('the loop is scheduled around the corner: lap 1 follows lap 0 with the same tones', () => {
  run((s, ctx) => {
    s.setActive(true);
    for (let t = 0; t <= 460; t += 5) { ctx.currentTime = t; s.pump(); }
    const lap = (n) => s.record.filter((r) => r.id.startsWith(`${n}:`) && r.skip === 0).map((r) => r.id.slice(2));
    assert.ok(lap(0).length > 60);
    assert.deepEqual(lap(1), lap(0));
    // and in time: lap 1's tones start 195 s after lap 0's
    const a = s.record.find((r) => r.id === '0:release/release/0'), b = s.record.find((r) => r.id === '1:release/release/0');
    assert.ok(Math.abs(b.when - a.when - 195) < 1e-6);
    assert.equal(s.position().lap, 2);
  });
});

test('switching a part off while it plays changes what is scheduled, and the music carries on in the same section', () => {
  run((s, ctx) => {
    s.setActive(true);
    ctx.currentTime = 100; // inside "the great call"
    s.pump();
    assert.equal(s.position().id, 'great-call');
    const was = s.position().offset;
    const n = (part) => s.record.filter((r) => r.part === part).length;
    assert.ok(n('swarm') > 0);
    s.record.length = 0;
    s.setArrangement(setPartEverywhere(s.getArrangement(), 'swarm', false));
    const after = s.position();
    assert.equal(after.id, 'great-call');
    assert.ok(Math.abs(after.offset - was) < 0.2, 'still at the same place');
    assert.equal(n('swarm'), 0);
    assert.ok(s.record.some((r) => r.part === 'wail'), 'the rest is still scheduled');
    assert.equal(s.stats.byPart.swarm, undefined);
    // a section taken out from under it: it goes on at the next one
    const gone = removeSection(s.getArrangement(), 'great-call');
    s.setArrangement(gone);
    assert.equal(s.position().id, 'wail');
    // an arrangement that is not valid is refused and changes nothing
    assert.throws(() => s.setArrangement({ ...gone, version: 0 }), /bad arrangement/);
    assert.equal(s.getArrangement(), gone);
  });
});

test('stopping fades the score out and stops its timer; playing again starts it over', () => {
  run((s, ctx) => {
    s.setActive(true);
    assert.ok(s.timer);
    s.setActive(false);
    assert.equal(s.timer, null);
    assert.equal(s.active, false);
    assert.equal(s.position(), null);
    const n = s.record.length;
    ctx.currentTime = 50; s.pump();
    assert.equal(s.record.length, n, 'nothing is scheduled while it is off');
    s.setActive(true);
    assert.equal(s.position().id, 'intro');
    assert.ok(s.record.length > n);
  });
});
