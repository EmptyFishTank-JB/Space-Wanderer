// Landing guidance, the words (src/flight/landing-guide.js): the steer cue, the approach prompts that replace "climb above 11 km", the Beetle's deploy prompt, and the idle hint's
// pacing. Spec sections 3, 5.1 and 6 of claude_review/Space-Wanderer_Grok_Bot_Landing_and_Transition_Feedback_Spec_2026-12-21.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wrap180, steer, markCue, approachPrompt, tooFast, deployPrompt, idleHint, idleAfter, IdleHint } from '../src/flight/landing-guide.js';

test('the steer word by how far off the track is: on course within 5, steer within 45, turn beyond', () => {
  assert.deepEqual(steer(3), { word: 'ON COURSE', cls: 'ok' });
  assert.deepEqual(steer(-5), { word: 'ON COURSE', cls: 'ok' });
  assert.deepEqual(steer(15), { word: 'STEER > 15°', cls: 'warn' });
  assert.deepEqual(steer(-30), { word: 'STEER < 30°', cls: 'warn' });
  assert.deepEqual(steer(120), { word: 'TURN > 120°', cls: 'alert' });
  assert.deepEqual(steer(-170), { word: 'TURN < 170°', cls: 'alert' });
  assert.equal(wrap180(350), -10); assert.equal(wrap180(-190), 170); assert.equal(wrap180(0), 0);
});

test('the cue: MARK, three-digit bearing, distance, and the steer word', () => {
  const c = markCue({ bearing: 42, heading: 30, d: 12.34 });
  assert.equal(c.text, 'MARK 042° · 12.3 KM · STEER > 12°');
  assert.equal(c.parts[1].cls, 'warn');
  assert.match(markCue({ bearing: 5, heading: 5, d: 0.4 }).text, /^MARK 005° · 400 M · ON COURSE$/);
  assert.match(markCue({ label: 'Harbor Town', bearing: 359, heading: 10, d: 3 }).text, /^HARBOR TOWN 359°/);
  assert.equal(markCue({ bearing: NaN, d: 3 }), null);
  assert.equal(markCue({ bearing: 10, d: 3 }).parts.length, 1, 'no heading: the cue without a steer word');
});

const K = (id, f) => f;
const A = (over) => ({ vs: -20, gear: false, hasMark: true, d: 6.2, bearing: 42, heading: 40, altM: 3000, gspeed: 150, label: 'MARK', K, ...over });

test('the approach prompt points at the mark, never back up to the gravity drive line', () => {
  assert.deepEqual(approachPrompt(A({})), ['MARK 6.2 KM 042° · ON COURSE']);
  assert.deepEqual(approachPrompt(A({ heading: 10 })), ['MARK 6.2 KM 042° · STEER > 32°']);
  assert.deepEqual(approachPrompt(A({ d: 1.4, altM: 820 })), ['SLOW: 1.4 KM · ALT 820 M']);
  assert.deepEqual(approachPrompt(A({ d: 0.1, gear: false })), ['OVER THE MARK · GEAR L']);
  assert.deepEqual(approachPrompt(A({ d: 0.1, gear: true })), ['OVER THE MARK: SET DOWN']);
  for (const a of [A({}), A({ d: 1 }), A({ d: 0.1 })]) for (const l of approachPrompt(a)) assert.ok(!/CLIMB|GRAVITY DRIVE/.test(l), l);
});

test('climbing keeps the old climb prompt (null: the caller keeps its own); no mark names how to make one', () => {
  assert.equal(approachPrompt(A({ vs: 12 })), null);
  assert.equal(approachPrompt(A({ hasMark: false, altM: 9000 })), null, 'high and no mark: the old prompt');
  assert.deepEqual(approachPrompt(A({ hasMark: false, altM: 900, gear: false })), ['NO MARK: 2 MAP TO MARK A SPOT', 'GEAR L']);
  assert.deepEqual(approachPrompt(A({ hasMark: false, altM: 900, gear: true })), ['NO MARK: 2 MAP TO MARK A SPOT']);
});

test('too fast for the distance: the limit falls with it, between 20 and 250 m/s', () => {
  assert.equal(tooFast(1.5, 90), false); assert.equal(tooFast(1.5, 120), true);
  assert.equal(tooFast(0.3, 25), true); assert.equal(tooFast(0.3, 15), false);
  assert.equal(tooFast(20, 240), false); assert.equal(tooFast(20, 260), true);
});

test('the deploy prompt: landed with the bay full, the key; blocked, why; the Beetle out and near, recall; nothing in the air', () => {
  assert.equal(deployPrompt({ landed: true, bay: true, out: false, why: null, K }), 'SHIFT+B DEPLOY THE BEETLE');
  assert.equal(deployPrompt({ landed: true, bay: true, out: false, why: null, K: (id) => (id === 'ship.rover' ? 'X+D-UP' : '') }), 'X+D-UP DEPLOY THE BEETLE');
  assert.match(deployPrompt({ landed: true, bay: true, out: false, why: 'No ground here: the ship is over water', K }), /^BEETLE: /);
  assert.ok(deployPrompt({ landed: true, bay: true, out: false, why: 'W'.repeat(60) + ' x', K }).length <= 36);
  assert.equal(deployPrompt({ landed: true, bay: true, out: true, recall: true, K }), 'SHIFT+B RECALL THE BEETLE');
  assert.equal(deployPrompt({ landed: true, bay: true, out: true, recall: false, K }), null);
  assert.equal(deployPrompt({ landed: false, bay: true, out: false, why: null, K }), null);
  assert.equal(deployPrompt({ landed: true, bay: false, out: false, why: null, K }), null, 'a ship without a bay');
});

test('the idle hint names the next action, first match', () => {
  const H = (o) => (idleHint({ word: 'FLIGHT', kind: 'ship', K, ...o }) || {}).text;
  assert.equal(H({ word: 'LANDED', landed: true, deployable: true }), 'NEXT: DEPLOY THE BEETLE SHIFT+B');
  assert.match(H({ word: 'LANDED', landed: true, beetleOut: true, beetleText: 'BEETLE 1.2 KM' }), /^NEXT: BEETLE 1\.2 KM · OR LIFT OFF SHIFT\+L/);
  assert.equal(H({ word: 'LANDED', landed: true }), 'NEXT: LIFT OFF SHIFT+L');
  assert.equal(H({ belowCeiling: true, hasMark: true, approach: 'MARK 6.2 KM 042° · ON COURSE' }), 'NEXT: MARK 6.2 KM 042° · ON COURSE');
  assert.equal(H({ belowCeiling: true }), 'NEXT: MARK A SPOT 2');
  assert.equal(H({ hasTarget: true }), 'NEXT: GRAVITY DRIVE J');
  assert.equal(H({ word: 'NORMAL SPACE' }), 'NEXT: PICK A TARGET T OR 2 MAP');
  assert.equal(H({ word: 'GRAVITY CRUISE', hasTarget: true, throttle0: true }), 'NEXT: THROTTLE UP W');
  assert.equal(H({ word: 'GRAVITY CRUISE', hasTarget: true, throttle0: false }), undefined);
  assert.equal(H({ kind: 'rover', word: 'BEETLE', nearLift: true }), 'NEXT: STOW B');
  assert.equal(H({ kind: 'rover', word: 'BEETLE', hasTarget: false }), 'NEXT: MARK A SPOT 2');
  assert.equal(H({ word: 'DOCKED', docked: true }), undefined, 'docked: the dock menu carries launch');
});

test('the quiet time: 8 s landed or in the Beetle, 12 s in flight', () => {
  assert.equal(idleAfter('LANDED', 'ship'), 8); assert.equal(idleAfter('BEETLE', 'rover'), 8); assert.equal(idleAfter('FLIGHT', 'ship'), 12); assert.equal(idleAfter('GRAVITY CRUISE', 'ship'), 12);
});

test('the idle pacing: after T quiet it shows; input hides it and the next waits twice as long; three and it stops until the situation changes', () => {
  const h = new IdleHint(), hint = { text: 'NEXT: LIFT OFF', ctx: 'LANDED' };
  const run = (s, o = {}) => { for (let t = 0; t < s - 1e-9; t += 0.1) h.tick(0.1, { hint, T: 8, ...o }); };
  run(7.5); assert.equal(h.shown(), null);
  run(1); assert.ok(h.shown(), 'at 8 s'); assert.equal(h.shown().text, 'NEXT: LIFT OFF');
  h.poke(); assert.equal(h.shown(), null, 'any input hides it at once');
  run(15); assert.equal(h.shown(), null, 'the second waits 16 s');
  run(1.5); assert.ok(h.shown());
  h.poke(); run(31); assert.equal(h.shown(), null, 'the third waits 32 s');
  run(1.5); assert.ok(h.shown());
  h.poke(); run(200); assert.equal(h.shown(), null, 'three shows and it stops');
  // a different situation starts again
  for (let t = 0; t < 8.5; t += 0.1) h.tick(0.1, { hint: { text: 'NEXT: X', ctx: 'FLIGHT' }, T: 8 });
  assert.ok(h.shown(), 'a new situation, counted afresh');
});

test('nothing busy: a banner, a red line, a panel hold it back and restart the wait; no hint, no hint', () => {
  const h = new IdleHint(), hint = { text: 'NEXT: LIFT OFF', ctx: 'LANDED' };
  for (let t = 0; t < 7; t += 0.1) h.tick(0.1, { hint, T: 8 });
  h.tick(0.1, { hint, T: 8, busy: true });
  for (let t = 0; t < 7; t += 0.1) h.tick(0.1, { hint, T: 8 });
  assert.equal(h.shown(), null, 'the wait began again');
  for (let t = 0; t < 2; t += 0.1) h.tick(0.1, { hint, T: 8 });
  assert.ok(h.shown());
  h.tick(0.1, { hint: null, T: 8 }); assert.equal(h.shown(), null, 'the situation ended: gone');
});
