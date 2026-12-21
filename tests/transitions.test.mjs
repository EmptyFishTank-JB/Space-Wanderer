// Landing and transition feedback, the pure part (src/flight/transitions.js): the mode chip's words, the banner table, the sub-line cut and the queue's stepped timings,
// preemption, coalescing and hold-back. Spec: claude_review/Space-Wanderer_Grok_Bot_Landing_and_Transition_Feedback_Spec_2026-12-21.md sections 1 and 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { modeChip, whereLine, transitionOf, fitSub, BannerQueue, BANNER_GLYPHS, WHERE_GLYPHS, IN_S, OUT_S } from '../src/flight/transitions.js';

const ship = (over = {}) => ({ kind: 'ship', mode: 'normal', fr: { kind: 'star' }, ...over });

test('the chip says one word for each mode', () => {
  assert.equal(modeChip(ship({ mode: 'gravity' })).word, 'GRAVITY CRUISE');
  assert.equal(modeChip(ship({ mode: 'glide' })).word, 'GLIDE');
  assert.equal(modeChip(ship({ mode: 'landed' })).word, 'LANDED');
  assert.equal(modeChip({ kind: 'rover', mode: 'normal', fr: { kind: 'spin' } }).word, 'BEETLE');
  assert.equal(modeChip({ kind: 'suit', mode: 'normal', fr: { kind: 'star' } }).word, 'ON FOOT');
  const d = modeChip(ship({ mode: 'docked', dock: 4 }));
  assert.equal(d.word, 'DOCKED'); assert.equal(d.count, 'PAD 4');
});

test('FLIGHT within three radii of a world, NORMAL SPACE elsewhere', () => {
  assert.equal(modeChip(ship(), { nearWorld: false }).word, 'NORMAL SPACE');
  assert.equal(modeChip(ship(), { nearWorld: true }).word, 'FLIGHT');
  assert.equal(modeChip(ship({ fr: { kind: 'spin', id: 'earth' } }), {}).word, 'FLIGHT', 'in a world\'s own turning frame it is near by definition');
});

test('the chip\'s classes and counts: charging and jump charge count down, the glide flashes when its nose is past the limit, a lost Beetle makes the jump charge red', () => {
  assert.equal(modeChip(ship({ mode: 'gravity' })).cls, 'gravity');
  const j = modeChip(ship({ jcharge: 1 }));
  assert.equal(j.word, 'JUMP CHARGE'); assert.equal(j.cls, 'warn'); assert.match(j.count, /^\d\.\d$/);
  assert.equal(modeChip(ship({ jcharge: 1 }), { beetleParked: true }).cls, 'alert');
  assert.equal(modeChip(ship({ mode: 'charging', charge: 1 })).word, 'CHARGING');
  assert.equal(modeChip(ship({ mode: 'glide' }), { glide: { breakIn: 2 } }).breaking, true);
  assert.equal(modeChip(ship({ mode: 'glide' }), { glide: { breakIn: null } }).breaking, false);
  assert.equal(modeChip({ kind: 'skiff', mode: 'normal', fr: { kind: 'star' } }).line, 'SKIFF · NORMAL SPACE');
});

test('the where-line is cut to 22 glyphs while the compass is drawn, 40 otherwise', () => {
  const s = 'near a world with a very long name indeed, in a system';
  assert.equal(whereLine(s, true).length, WHERE_GLYPHS);
  assert.equal(whereLine(s, false).length, 40);
  assert.equal(WHERE_GLYPHS, 22);
  assert.equal(whereLine('Earth', true), 'EARTH');
});

test('a sub-line is cut by dropping its last middle-dot part first, then words from the end, never mid-word, no ellipsis', () => {
  assert.equal(fitSub('A · BB · CCC', 10), 'A · BB');
  assert.equal(fitSub('A · BB · CCC', 5), 'A');
  assert.equal(fitSub('ONE TWO THREE FOUR', 12), 'ONE TWO');
  assert.equal(fitSub('SHORT', 44), 'SHORT');
  assert.ok(!fitSub('X'.repeat(60) + ' · Y', 20).includes('…'));
  for (const ev of [{ kind: 'glideDone', name: 'A very long mark name indeed here', km: 6.2 }, { kind: 'landed', body: 'Earth', beetle: true }, { kind: 'emergency', why: 'W'.repeat(80) }]) {
    const b = transitionOf(ev, (id, f) => f);
    assert.ok(b.title.length <= BANNER_GLYPHS && b.sub.length <= BANNER_GLYPHS, JSON.stringify(b));
  }
});

test('each event gives its banner: title, sub-line, class, priority', () => {
  const K = (id, f) => f, T = (ev) => transitionOf(ev, K);
  assert.equal(T({ kind: 'nothing' }), null);
  let b = T({ kind: 'gravity' }); assert.equal(b.title, 'GRAVITY CRUISE'); assert.equal(b.cls, 'gravity'); assert.equal(b.prio, 2); assert.match(b.sub, /DROPS OUT/);
  b = T({ kind: 'dropped', km: 5 }); assert.equal(b.title, 'DROPPED OUT'); assert.match(b.sub, /GRAVITY CRUISE OFF/);
  b = T({ kind: 'dropped', km: 7.5, station: 'Sagan Spire' }); assert.match(b.sub, /REQUEST DOCKING B/);
  b = T({ kind: 'emergency', why: 'Interdicted' }); assert.equal(b.cls, 'alert'); assert.equal(b.prio, 1); assert.equal(b.supersedesToast, false);
  b = T({ kind: 'glide', name: 'Landing', km: 42 }); assert.equal(b.title, 'GLIDE'); assert.match(b.sub, /^TO LANDING · 42\.0 KM/);
  b = T({ kind: 'glideDone', name: 'Landing', km: 6.2 }); assert.equal(b.title, 'GLIDE COMPLETE'); assert.match(b.sub, /^STEER TO MARK · 6\.2 KM · GEAR L/);
  b = T({ kind: 'glideEnded', changed: true }); assert.equal(b.sub, 'TARGET CHANGED'); assert.equal(b.cls, 'warn');
  b = T({ kind: 'glideBroken', hull: 0.97 }); assert.match(b.sub, /^HULL 97%/); assert.equal(b.prio, 1);
  b = T({ kind: 'gearDown' }); assert.equal(b.title, 'GEAR DOWN');
  b = T({ kind: 'landed', body: 'Earth', beetle: true }); assert.equal(b.title, 'LANDED'); assert.match(b.sub, /DEPLOY THE BEETLE SHIFT\+B/);
  b = T({ kind: 'landed', body: 'Earth' }); assert.equal(b.sub, 'EARTH');
  b = T({ kind: 'landed', body: 'Earth', base: 'Harbor', pad: 2 }); assert.equal(b.sub, 'HARBOR · PAD 2');
  b = T({ kind: 'landed', body: 'Venus', spire: 'Cloud Gate', pad: 3, cleared: false }); assert.equal(b.cls, 'warn'); assert.match(b.sub, /UNCLEARED/);
  b = T({ kind: 'liftoff', min: 11 }); assert.equal(b.title, 'LIFT OFF'); assert.match(b.sub, /GEAR UP L · CLIMB ABOVE 11\.0 KM/);
  b = T({ kind: 'beetleParked', body: 'Earth', system: 'Sol' }); assert.equal(b.title, 'BEETLE PARKED'); assert.match(b.sub, /^ON EARTH/);
  b = T({ kind: 'beetleDeployed', kit: 'Cargo pallet' }); assert.equal(b.title, 'BEETLE DEPLOYED'); assert.match(b.sub, /^CARGO PALLET · B AT THE LIFT STOWS/);
  b = T({ kind: 'beetleRecalled' }); assert.equal(b.prio, 3);
  b = T({ kind: 'beetleStowed', helm: true }); assert.equal(b.sub, 'BACK AT THE HELM');
  b = T({ kind: 'beetleLost' }); assert.equal(b.cls, 'warn'); assert.match(b.sub, /BUY A NEW ONE/);
  b = T({ kind: 'moduleFitted', text: 'Fitted: Prismatic shield' }); assert.equal(b.title, 'MODULE FITTED'); assert.equal(b.sub, 'PRISMATIC SHIELD');
  b = T({ kind: 'waypointSet', name: 'Landing', coords: '12.3N 4.5E' }); assert.equal(b.title, 'WAYPOINT SET'); assert.match(b.sub, /LANDING/);
  b = T({ kind: 'docked', pad: 4, name: 'Sagan' }); assert.equal(b.sub, 'PAD 4 · SAGAN');
  b = T({ kind: 'launch', pad: 4 }); assert.match(b.sub, /^PAD 4/);
  b = T({ kind: 'clear', name: 'Sagan' }); assert.match(b.title, /^CLEAR OF SAGAN/);
});

test('a banner that says what the toast says withholds it; an alert keeps its own sentence', () => {
  const K = (id, f) => f;
  for (const k of ['landed', 'docked', 'gravity', 'glideDone', 'liftoff', 'gearDown']) assert.equal(transitionOf({ kind: k, name: 'x', body: 'y', pad: 1 }, K).supersedesToast, true, k);
  for (const k of ['emergency', 'glideBroken', 'glideEnded']) assert.equal(transitionOf({ kind: k }, K).supersedesToast, false, k);
});

test('the key shown follows the binding: a controller\'s button replaces the key', () => {
  const K = (id, f) => (id === 'ship.gear' ? 'B+D-DOWN' : f);
  assert.match(transitionOf({ kind: 'glideDone', name: 'M', km: 5 }, K).sub, /GEAR B\+D-DOWN/);
});

// ── the queue ──
const B = (id, prio = 2, hold = 1.6, title = id.toUpperCase()) => ({ id, title, sub: '', cls: 'ok', prio, hold, supersedesToast: true });
const run = (q, s, dt = 0.01) => { for (let t = 0; t < s - 1e-9; t += dt) q.tick(dt); };

test('stepped timings: the box wipes open in three steps over 0.12 s, holds, then fades in three steps over 0.36 s', () => {
  const q = new BannerQueue(); q.push(B('a'));
  const at = (t) => { const x = new BannerQueue(); x.push(B('a')); for (let s = 0; s < Math.round(t * 1000); s++) x.tick(0.001); return x.view(); };
  const k = (t) => at(t) && +at(t).k.toFixed(2);
  assert.equal(k(0.0), 0.33); assert.equal(k(0.05), 0.67); assert.equal(k(0.1), 1);
  assert.equal(at(0.0).text, false, 'the words only on the last step');
  assert.equal(at(0.05).text, false);
  assert.equal(at(0.1).text, true);
  assert.equal(at(0.13).text, true);
  assert.equal(at(1.0).alpha, 1);
  const h = IN_S + 1.6; // (the fade-out begins)
  assert.equal(at(h + 0.01).alpha, 1); assert.equal(at(h + 0.13).alpha, 0.66); assert.equal(at(h + 0.25).alpha, 0.33);
  assert.equal(at(h + OUT_S + 0.01), null, 'gone after the fade');
  assert.equal(IN_S, 0.12); assert.equal(OUT_S, 0.36);
});

test('a strictly higher priority replaces the current banner at once, with no wipe-in; a lower one waits', () => {
  const q = new BannerQueue(); q.push(B('t', 2)); run(q, 0.3);
  q.push(B('minor', 3)); assert.equal(q.view().b.id, 't', 'lower waits');
  q.push(B('alert', 1)); const v = q.view(); assert.equal(v.b.id, 'alert'); assert.equal(v.k, 1, 'no wipe-in'); assert.equal(v.text, true);
  q.push(B('confirm', 0)); assert.equal(q.view().b.id, 'confirm');
});

test('the same priority: the newer replaces the current one only after it has shown 0.5 s, else it waits', () => {
  const q = new BannerQueue(); q.push(B('one', 2)); run(q, 0.2);
  q.push(B('two', 2)); assert.equal(q.view().b.id, 'one');
  run(q, 0.2); assert.equal(q.view().b.id, 'one', 'only 0.4 s');
  run(q, 0.2); assert.equal(q.view().b.id, 'two', 'now it has shown 0.5 s');
  assert.deepEqual(q.log, ['one', 'two']);
});

test('the same id coalesces: the hold restarts and the words update', () => {
  const q = new BannerQueue(); q.push({ ...B('glide', 2, 1.0), sub: 'FIRST' }); run(q, 0.9);
  q.push({ ...B('glide', 2, 1.0), sub: 'SECOND' });
  assert.equal(q.view().b.sub, 'SECOND'); assert.equal(q.queue.length, 0);
  run(q, 0.9); assert.ok(q.view() && q.view().alpha === 1, 'still holding: 0.9 s after the restart');
  assert.deepEqual(q.log, ['glide'], 'shown once');
});

test('the queue keeps three, the oldest dropped', () => {
  const q = new BannerQueue(); q.push(B('cur', 2));
  for (const id of ['a', 'b', 'c', 'd']) q.push(B(id, 3));
  assert.deepEqual(q.queue.map((b) => b.id), ['b', 'c', 'd']);
});

test('a red line up holds prio 2 and 3 back (the one showing is dimmed); prio 1 and 0 show regardless', () => {
  const q = new BannerQueue(); q.push(B('first', 2, 0.2)); run(q, 0.1);
  q.push(B('next', 2, 1));
  q.tick(0.01, { critical: true }); assert.ok(Math.abs(q.view().alpha - 0.66) < 1e-9);
  for (let i = 0; i < 100; i++) q.tick(0.01, { critical: true });
  assert.equal(q.view(), null, 'the first ran out and the held one is not promoted');
  q.push(B('alert', 1)); q.tick(0.01, { critical: true }); assert.equal(q.view().b.id, 'alert', 'the alert shows');
  const r = new BannerQueue(); r.push(B('a', 2, 0.2)); r.push(B('b', 2, 1)); for (let i = 0; i < 100; i++) r.tick(0.01, { critical: false }); assert.equal(r.view().b.id, 'b', 'with the line gone it comes up');
});

test('paused (a full-screen map): the hold does not run', () => {
  const q = new BannerQueue(); q.push(B('a', 2, 0.5)); run(q, 0.2);
  for (let i = 0; i < 500; i++) q.tick(0.01, { paused: true });
  assert.equal(q.view().b.id, 'a'); assert.ok(q.view().alpha === 1);
  run(q, 0.6); assert.ok(q.view().alpha < 1, 'it runs again once the map is closed');
});
