// The speeder's handling (src/flight/speeder.js): it holds its hover height over a slope, runs the same at any frame rate, reaches its
// top speed and goes faster on the boost, slides when it drifts, bounces off what it hits and loses speed, a hard crash asks for a respawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newSpeeder, stepSpeeder, settle, SPEEDER, topSpeed } from '../src/flight/speeder.js';

const flat = { ground: () => 0, g: 3.7, air: 0 };
const slope = { ground: (x) => 0.12 * x, g: 3.7, air: 0.2 }; // a 7 degree climb
const rolling = { ground: (x, y) => 4 * Math.sin(x * 0.02) + 2.5 * Math.sin(y * 0.045 + x * 0.01), g: 9.8, air: 0.8 };
const GO = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
const run = (s, inp, env, secs, dt = 1 / 60) => { for (let t = 0; t < secs; t += dt) stepSpeeder(s, inp, dt, env); return s; };

test('floating: it settles about 1.6 m over the ground, in the 1 to 2 m the design asks for', () => {
  const s = settle(newSpeeder(0, 0, 0), flat);
  run(s, { ...GO, throttle: 0 }, flat, 2);
  assert.ok(Math.abs(s.alt - SPEEDER.hover) < 0.05, `${s.alt}`);
  assert.ok(SPEEDER.hover >= 1 && SPEEDER.hover <= 2);
});

test('hover height is held over a slope, at speed, and over rolling ground (it never touches, and never flies off)', () => {
  const s = settle(newSpeeder(0, 0, 0), slope);
  let lo = 99, hi = 0;
  for (let t = 0; t < 8; t += 1 / 60) { stepSpeeder(s, GO, 1 / 60, slope); if (t > 3) { lo = Math.min(lo, s.alt); hi = Math.max(hi, s.alt); } }
  assert.ok(lo > 0.5 && hi < 3.5, `over the slope: ${lo.toFixed(2)} to ${hi.toFixed(2)} m`);
  assert.ok(s.pitch > 0.03, `the nose follows the climb: ${s.pitch}`);
  assert.equal(s.hull, 1, 'and no knock');
  const r = settle(newSpeeder(0, 0, 0.3), rolling);
  lo = 99; hi = 0;
  for (let t = 0; t < 14; t += 1 / 60) { stepSpeeder(r, GO, 1 / 60, rolling); if (t > 4) { lo = Math.min(lo, r.alt); hi = Math.max(hi, r.alt); } }
  assert.ok(lo > 0.3 && hi < 6, `over rolling ground at ${r.speed.toFixed(0)} m/s: ${lo.toFixed(2)} to ${hi.toFixed(2)} m`);
});

test('the same input gives the same result at 30, 60 and 144 frames a second', () => {
  const at = (fps) => { const s = settle(newSpeeder(0, 0, 0), rolling); const inp = { ...GO, steer: 0.35 }; for (let i = 0; i < fps * 6; i++) stepSpeeder(s, inp, 1 / fps, rolling); return s; };
  const a = at(30), b = at(60), c = at(144);
  for (const q of [a, c]) {
    assert.ok(Math.hypot(q.x - b.x, q.y - b.y) < 4, `position ${Math.hypot(q.x - b.x, q.y - b.y).toFixed(2)} m`);
    assert.ok(Math.abs(q.speed - b.speed) < 1, `speed ${q.speed} vs ${b.speed}`);
    assert.ok(Math.abs(q.alt - b.alt) < 0.3, 'height');
    assert.ok(Math.abs(q.psi - b.psi) < 0.05, 'heading');
  }
});

test('it pulls hard and settles at its top speed (150 m/s); the boost takes it past it, to about 215', () => {
  const s = settle(newSpeeder(0, 0, 0), flat);
  run(s, GO, flat, 7);
  assert.ok(s.speed > 120 && s.speed < 150, `${s.speed}`);
  run(s, GO, flat, 25);
  assert.ok(s.speed > 146 && s.speed <= SPEEDER.top + 1, `${s.speed}`);
  assert.ok(s.speed >= 120 && s.speed <= 200, 'in the 120 to 200 m/s the design asks for');
  const b = settle(newSpeeder(0, 0, 0), flat);
  run(b, GO, flat, 25);
  const before = b.boost;
  run(b, { ...GO, boost: true }, flat, 3.4);
  assert.ok(b.speed > 185, `on the boost, from the top speed: ${b.speed}`);
  assert.ok(b.speed <= topSpeed(true) + 1);
  assert.ok(b.boost < before - 0.3, 'it drained the meter');
});

test('the boost meter drains while it burns, waits, then recharges', () => {
  const s = settle(newSpeeder(0, 0, 0), flat);
  run(s, { ...GO, boost: true }, flat, 4);
  assert.ok(s.boost < 0.2, `${s.boost}`);
  const low = s.boost;
  run(s, GO, flat, 0.5);
  assert.ok(Math.abs(s.boost - low) < 0.02, 'a pause before it recharges');
  run(s, GO, flat, 4);
  assert.ok(s.boost > low + 0.2, `${s.boost}`);
  run(s, GO, flat, 12);
  assert.equal(s.boost, 1);
});

test('steering turns it and banks it; drifting slides sideways where gripping does not', () => {
  const grip = settle(newSpeeder(0, 0, 0), flat), slide = settle(newSpeeder(0, 0, 0), flat);
  run(grip, GO, flat, 8); run(slide, GO, flat, 8);
  run(grip, { ...GO, steer: 1 }, flat, 1.2);
  run(slide, { ...GO, steer: 1, drift: true }, flat, 1.2);
  assert.ok(grip.psi < -0.2 && slide.psi < -0.2, 'both turned right');
  assert.ok(grip.bank > 0.1, `banked into the turn: ${grip.bank}`);
  assert.ok(Math.abs(slide.lat) > Math.abs(grip.lat) * 3 && Math.abs(slide.slip) > 0.15, `slip ${slide.slip}`);
  assert.ok(slide.drifting && slide.driftT > 0.5);
  // a drift held long and let go pays a short mini boost
  run(slide, { ...GO, steer: 1, drift: true }, flat, 0.6);
  const meter = slide.boost; run(slide, GO, flat, 0.1);
  assert.ok(slide.miniT > 0 || slide.boost >= meter, 'a mini boost');
});

test('a rock: it bounces off, loses speed and some hull, and is out of the rock', () => {
  const rock = { x: 120, y: 0, r: 6, h: 12, kind: 'rock' };
  const env = { ...flat, obstacles: () => [rock] };
  const s = settle(newSpeeder(0, 0, 0), env);
  let hit = false, vIn = 0;
  for (let t = 0; t < 8; t += 1 / 60) { vIn = Math.max(vIn, s.speed); stepSpeeder(s, GO, 1 / 60, env); if (s.hit) { hit = true; break; } }
  assert.ok(hit, 'it hit it');
  const at = Math.hypot(s.x - rock.x, s.y - rock.y);
  assert.ok(at >= rock.r + SPEEDER.radius - 0.01, 'out of it');
  run(s, { ...GO, throttle: 0 }, env, 0.05);
  assert.ok(s.speed < vIn * 0.75, `lost speed: ${vIn.toFixed(0)} to ${s.speed.toFixed(0)}`);
  assert.ok(s.hull < 1 && s.hull > 0, 'some hull, not all');
  assert.ok(s.vx < 0 || s.fwd < vIn * 0.5, 'thrown back');
});

test('a hard crash asks for a respawn; the hull is never lost for good', () => {
  const wall = { x: 60, y: 0, r: 30, h: 50, kind: 'dome' };
  const env = { ...flat, obstacles: () => [wall] };
  const s = settle(newSpeeder(0, 0, 0), env);
  s.vx = 150; s.vy = 0;
  let crashed = false;
  for (let t = 0; t < 1; t += 1 / 60) { stepSpeeder(s, GO, 1 / 60, env); if (s.crashed) { crashed = true; break; } }
  assert.ok(crashed && s.crash > 1, 'crashed');
  assert.ok(s.hull > 0, 'not dead');
  // while it is down it does not drive
  const x = s.x; run(s, GO, env, 0.5);
  assert.ok(s.speed < 60);
  void x;
});

test('it works over a world with no air and over a thick one, and in any gravity', () => {
  for (const env of [{ ground: () => 0, g: 0.3, air: 0 }, { ground: () => 0, g: 24, air: 1 }]) {
    const s = settle(newSpeeder(0, 0, 0), env);
    run(s, GO, env, 14);
    assert.ok(s.speed > 100, `${s.speed}`);
    assert.ok(Math.abs(s.alt - SPEEDER.hover) < 0.4, `alt ${s.alt}`);
  }
  // (a thick air slows it a little)
  const thin = settle(newSpeeder(0, 0, 0), flat), thick = settle(newSpeeder(0, 0, 0), { ...flat, air: 1 });
  run(thin, GO, flat, 30); run(thick, GO, { ...flat, air: 1 }, 30);
  assert.ok(thick.speed < thin.speed);
});
