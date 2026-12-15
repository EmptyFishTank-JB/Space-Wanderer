// The sense of speed (src/flight/speedfx.js, src/render/speedpost.js): each effect grows with speed and acceleration, the boost adds, the
// SPEED EFFECTS setting scales them (LOW is much calmer), each is tunable, and the existing film and motion blur settings are respected.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newFx, stepFx, restFx, fovAt, FX, LEVEL, SPEED_NAMES, SPEED_LEVELS, SPEED_DEFAULT, levelOf } from '../src/flight/speedfx.js';
import { SPEEDER } from '../src/flight/speeder.js';
import { speedPost, clearSpeedPost, speedPostOn, blurTaps } from '../src/render/speedpost.js';
import { filmParams } from '../src/render/film.js';
import { GFX, gfx, setGfx } from '../src/render/graphics.js';
import { drawSpeedCues } from '../src/flight/speedcues.js';

const at = (speed, extra = {}, level = 1, secs = 3, o = {}) => {
  const fx = newFx(), s = { speed, accel: 0, bank: 0, slip: 0, rough: 0, alt: 1.6, boosting: false, drifting: false, ...extra };
  let out; for (let i = 0; i < secs * 60; i++) out = stepFx(fx, s, 1 / 60, { level, ...o });
  return out;
};

test('the field of view widens with speed, from about 70 degrees to about 95 at the top speed, more on the boost, eased', () => {
  const r = at(0), top = at(SPEEDER.top), boost = at(SPEEDER.top * 1.3, { boosting: true });
  assert.ok(r.fov > 69 && r.fov < 71, `${r.fov}`);
  assert.ok(top.fov > 93 && top.fov < 96.5, `${top.fov}`);
  assert.ok(boost.fov > top.fov + 5, `${boost.fov} on the boost`);
  assert.ok(boost.fov < 108);
  assert.ok(at(75).fov > r.fov + 5 && at(75).fov < top.fov - 5, 'in between');
  assert.ok(Math.abs(fovAt(1) - 95) < 0.01 && Math.abs(fovAt(0) - 70) < 0.01);
  // eased: a step to speed doesn't jump the field of view in one frame
  const fx = newFx(), s = { speed: SPEEDER.top, accel: 0, bank: 0, slip: 0, rough: 0, alt: 1.6, boosting: false };
  const first = stepFx(fx, s, 1 / 60, { level: 1 }).fov;
  assert.ok(first < 71.5, `${first}`);
  assert.ok(at(SPEEDER.top, {}, 1, 0.4).fov < top.fov - 2, 'still opening after 0.4 s');
});

test('the camera is pulled back under acceleration and pushed in on braking, and lower at speed', () => {
  const rest = at(60), pull = at(60, { accel: 30 }), brake = at(60, { accel: -60 }), fast = at(SPEEDER.top);
  assert.ok(pull.back > rest.back + 1, `${pull.back} vs ${rest.back}`);
  assert.ok(brake.back < rest.back - 0.8, `${brake.back}`);
  assert.ok(fast.up < rest.up, 'lower at speed');
  assert.ok(rest.back > 6 && rest.back < 15 && rest.up > 2 && rest.up < 5, 'low and close');
  assert.ok(at(60, {}, 1, 3, { view: 'close' }).back < rest.back - 3, 'the close view is closer');
});

test('shake: a hum that grows with speed and rough ground and the boost, a jolt from a knock that dies away; roll follows the bank', () => {
  const rms = (o) => Math.hypot(...o.shake);
  const samples = (speed, extra) => { const fx = newFx(), s = { speed, accel: 0, bank: 0, slip: 0, rough: 0, alt: 1.6, boosting: false, ...extra }; let m = 0; for (let i = 0; i < 240; i++) m = Math.max(m, rms(stepFx(fx, s, 1 / 60, { level: 1 }))); return m; };
  const slow = samples(20), fast = samples(SPEEDER.top), rough = samples(SPEEDER.top, { rough: 1 }), boost = samples(SPEEDER.top, { boosting: true });
  assert.ok(fast > slow * 2.5, `${slow} -> ${fast}`);
  assert.ok(rough > fast * 1.2 && boost > fast * 1.05);
  assert.ok(fast < 0.4, 'subtle: well under half a meter');
  const fx = newFx(), s = { speed: 100, accel: 0, bank: 0, slip: 0, rough: 0, alt: 1.6, boosting: false };
  stepFx(fx, s, 1 / 60, { level: 1 });
  s.hit = { kind: 'rock', impact: 50, t: 1 };
  const jolt = stepFx(fx, s, 1 / 60, { level: 1 }).impulse;
  let later; for (let i = 0; i < 120; i++) later = stepFx(fx, s, 1 / 60, { level: 1 }).impulse;
  assert.ok(jolt > 0.5 && later < jolt * 0.2, `${jolt} -> ${later}`);
  assert.ok(at(80, { bank: 0.4 }).roll > 0.1 && at(80, { bank: -0.4 }).roll < -0.1, 'rolls with the bank');
});

test('the lens: blur, fringes and dark corners grow with speed, the boost kicks them (a pulse and a flash), then they settle', () => {
  const rest = at(0), mid = at(75), top = at(SPEEDER.top), boost = at(SPEEDER.top * 1.3, { boosting: true });
  assert.ok(rest.blur < 0.02 && rest.caK < 1.01);
  assert.ok(mid.blur > 0.02 && top.blur > mid.blur && boost.blur > top.blur);
  assert.ok(top.caK > 2.5 && top.caK < 4.5, `${top.caK}`);
  assert.ok(boost.caK > top.caK);
  assert.ok(top.vig > mid.vig && mid.vig > rest.vig);
  // the kick: the first moments of a boost flash and pulse the corners, then it settles
  const fx = newFx(), s = { speed: SPEEDER.top, accel: 0, bank: 0, slip: 0, rough: 0, alt: 1.6, boosting: false };
  for (let i = 0; i < 120; i++) stepFx(fx, s, 1 / 60, { level: 1 });
  const calm = stepFx(fx, s, 1 / 60, { level: 1 });
  s.boosting = true;
  let peak = 0, peakVig = 0;
  for (let i = 0; i < 40; i++) { const o = stepFx(fx, s, 1 / 60, { level: 1 }); peak = Math.max(peak, o.flash); peakVig = Math.max(peakVig, o.vig); }
  assert.ok(peak > 0.5 && peakVig > calm.vig + 0.1, `${peak} ${peakVig}`);
  let late; for (let i = 0; i < 180; i++) late = stepFx(fx, s, 1 / 60, { level: 1 });
  assert.ok(late.flash < 0.05, 'the flash dies away even with the boost held');
});

test('cues: streaks in the air from a quarter of the top speed, more on the boost; ground specks and dust with speed and nearness to the ground', () => {
  assert.equal(at(SPEEDER.top * 0.2).streaks, 0);
  assert.ok(at(SPEEDER.top * 0.6).streaks > 0.2);
  assert.ok(at(SPEEDER.top).streaks > at(SPEEDER.top * 0.6).streaks);
  assert.ok(at(SPEEDER.top).flecks > at(30).flecks);
  assert.ok(at(100).dust > 0.5 && at(100, { alt: 12 }).dust < 0.1, 'no dust when it is high over the ground');
  assert.ok(at(100, { drifting: true }).dust > at(100).dust);
});

test('SPEED EFFECTS: LOW, MEDIUM (the default) and HIGH scale every effect; LOW is much calmer, HIGH stronger', () => {
  assert.deepEqual(SPEED_NAMES, ['LOW', 'MEDIUM', 'HIGH']);
  assert.equal(SPEED_DEFAULT, 1);
  const row = GFX.find((r) => r.id === 'speedFx');
  assert.ok(row && row.names.join() === 'LOW,MEDIUM,HIGH' && row.values.join() === SPEED_LEVELS.join());
  assert.equal(gfx('speedFx'), 1, 'MEDIUM by default');
  assert.equal(setGfx('speedFx', 2), 2); assert.equal(setGfx('speedFx', 7), 2, 'a value the row does not take is refused'); setGfx('speedFx', 1);
  const o = [0, 1, 2].map((l) => at(SPEEDER.top, { accel: 20, bank: 0.3, rough: 0.5, boosting: false }, l));
  for (const k of ['fov', 'blur', 'caK', 'vig', 'streaks']) { assert.ok(o[0][k] < o[1][k] && o[1][k] < o[2][k], `${k}: ${o.map((x) => x[k].toFixed(2))}`); }
  assert.ok(Math.hypot(...o[0].shake) < Math.hypot(...o[1].shake) * 0.5 || Math.hypot(...o[0].shake) < 0.05);
  assert.ok(o[0].fov - 70 < (o[1].fov - 70) * 0.5, 'LOW opens the view far less');
  assert.ok(Math.abs(o[0].roll) < Math.abs(o[1].roll) * 0.6);
  assert.deepEqual(levelOf(9), LEVEL[1], 'a stray value is MEDIUM');
  // every effect has a number to tune
  for (const k of ['fov', 'cam', 'shake', 'roll', 'blur', 'ca', 'vig', 'streaks', 'flecks']) assert.ok(FX[k] !== undefined, k);
});

test('the existing settings are respected: motion blur on eases the radial blur; the film look off keeps the fringes off', () => {
  const plain = at(SPEEDER.top, {}, 1, 3, { motionBlur: 0 }), withMb = at(SPEEDER.top, {}, 1, 3, { motionBlur: 2 });
  assert.ok(withMb.blur < plain.blur * 0.75 && withMb.blur > 0);
  clearSpeedPost();
  const base = filmParams(1);
  speedPost.caK = 3; speedPost.vig = 0.1;
  const fast = filmParams(1);
  assert.ok(fast.ca > base.ca * 2.9 && fast.vignette > base.vignette + 0.05 && fast.grain === base.grain);
  assert.equal(filmParams(0), null, 'FILM LOOK off: the speeder does not bring the fringes back');
  assert.ok(speedPostOn());
  clearSpeedPost();
  assert.deepEqual(filmParams(1), base);
  assert.ok(!speedPostOn());
});

test('the radial blur: none at rest, more taps and a wider spread as speed grows, the strongest at the edge (scaled copies about the middle)', () => {
  assert.deepEqual(blurTaps(0), []);
  const a = blurTaps(0.2), b = blurTaps(0.9);
  assert.ok(a.length >= 2 && b.length > a.length);
  assert.ok(b[b.length - 1].scale > a[a.length - 1].scale);
  assert.ok(b.every((t) => t.scale > 1 && t.alpha > 0 && t.alpha <= 0.5));
});

test('the cues are painted into the frame, depth-tested, and recorded for the card where there is one', () => {
  const W = 64, H = 36, col = new Uint32Array(W * H), dep = new Float32Array(W * H);
  const pack = ([r, g, b]) => (255 << 24) | (Math.min(255, b | 0) << 16) | (Math.min(255, g | 0) << 8) | Math.min(255, r | 0);
  const cam = { p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] };
  const o = { cam, speedCues: { lines: [{ a: [0.0000, 0.0001, 0.02], b: [0.0001, 0.0001, 0.03], c: [200, 200, 200], w: 0.8 }], puffs: [{ p: [0, 0, 0.01], r: 1, c: [170, 150, 125], a: 0.5 }] } };
  const res = drawSpeedCues(o, { R: { color: col, depth: dep }, BL: null, W, H, FOCAL: 60, pack });
  assert.equal(res.lines, 1); assert.equal(res.puffs, 1);
  assert.ok(col.some((v) => v !== 0), 'something painted');
  // behind a nearer thing: nothing
  const col2 = new Uint32Array(W * H), dep2 = new Float32Array(W * H).fill(1e6);
  drawSpeedCues(o, { R: { color: col2, depth: dep2 }, BL: null, W, H, FOCAL: 60, pack });
  assert.ok(col2.every((v) => v === 0));
  // recorded
  const seen = { add: 0, disc: 0 };
  drawSpeedCues(o, { R: { color: col, depth: dep }, BL: { add: () => seen.add++, disc: () => seen.disc++ }, W, H, FOCAL: 60, pack });
  assert.ok(seen.add > 0 && seen.disc === 1);
  assert.deepEqual(drawSpeedCues({ cam }, { R: { color: col, depth: dep }, W, H, FOCAL: 60, pack }), { lines: 0, puffs: 0 });
  assert.ok(restFx().fov < 71);
});
