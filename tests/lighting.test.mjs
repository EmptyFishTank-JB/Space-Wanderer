import test from 'node:test';
import assert from 'node:assert/strict';
import { smoothstep, coneFalloff, rangeFalloff, sunSoft, softOn, bayer, GLSL_LIGHT } from '../src/flight/lighting.js';
import { lampColor } from '../src/flight/render.js';
import { POOL_RINGS } from '../src/flight/builtmesh.js';

const steps = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
/** The biggest jump between neighbors of f sampled over [a, b], and the biggest change of that jump (a corner shows there). */
function roughness(f, a, b, n = 2000) {
  const v = steps(a, b, n).map(f);
  let jump = 0, bend = 0;
  for (let i = 1; i < v.length; i++) jump = Math.max(jump, Math.abs(v[i] - v[i - 1]));
  for (let i = 2; i < v.length; i++) bend = Math.max(bend, Math.abs(v[i] - 2 * v[i - 1] + v[i - 2]));
  return { jump, bend };
}

test('smoothstep: 0 and 1 at its ends, flat there, and in between monotone', () => {
  assert.equal(smoothstep(0, 1, -3), 0);
  assert.equal(smoothstep(0, 1, 3), 1);
  assert.ok(Math.abs(smoothstep(0, 1, 0.5) - 0.5) < 1e-12);
  let prev = -1;
  for (const x of steps(0, 1, 100)) { const y = smoothstep(0, 1, x); assert.ok(y >= prev); prev = y; }
  assert.ok(smoothstep(0, 1, 1e-3) < 1e-5 && 1 - smoothstep(0, 1, 1 - 1e-3) < 1e-5);
});

test('the spot cone: 0 at and beyond the outer angle, 1 within the inner, no step between', () => {
  const co = Math.cos(0.42), ci = Math.cos(0.16);
  assert.equal(coneFalloff(co, co, ci), 0);
  assert.equal(coneFalloff(co - 0.2, co, ci), 0);
  assert.equal(coneFalloff(ci, co, ci), 1);
  assert.equal(coneFalloff(1, co, ci), 1);
  // the angle off the axis swept through the edge: the light goes to nothing with no jump, and with no corner at either end
  const f = (ang) => coneFalloff(Math.cos(ang), co, ci);
  const { jump, bend } = roughness(f, 0.1, 0.5, 4000);
  assert.ok(jump < 0.005, `a step of ${jump}`);
  assert.ok(bend < 0.0005, `a corner of ${bend}`);
  // zero slope where it meets 0: just inside the edge it is still next to nothing
  assert.ok(f(0.42 - 1e-3) < 1e-4);
});

test('the lamp reach: 1 at the lamp, falling about as the inverse square, exactly 0 at the range and beyond, with no slope there', () => {
  const R = 100;
  assert.equal(rangeFalloff(0, R), 1);
  assert.equal(rangeFalloff(R, R), 0);
  assert.equal(rangeFalloff(R * 3, R), 0);
  const f = (d) => rangeFalloff(d, R);
  let prev = 2;
  for (const d of steps(0, R, 400)) { const v = f(d); assert.ok(v <= prev + 1e-12, 'never brighter farther off'); prev = v; }
  const { jump, bend } = roughness(f, 0, R * 1.2, 4000);
  assert.ok(jump < 0.01 && bend < 0.0005, `jump ${jump}, bend ${bend}`);
  assert.ok(f(R - 0.01) < 1e-6, 'it dies away into the range with no circle');
  // near the inverse square in the middle: twice as far, about a quarter as much, between 0.15 and 0.5 of the nearer one
  const r = f(40) / f(20);
  assert.ok(r > 0.15 && r < 0.5, `ratio ${r}`);
});

test('the terminator: the sun\'s share is 0 on the night side, 1 at noon, smooth through both ends, the same as before in the middle', () => {
  assert.equal(sunSoft(-1), 0);
  assert.equal(sunSoft(1), 1);
  assert.equal(sunSoft(-0.04 / 1.05), 0);
  const { jump, bend } = roughness(sunSoft, -1, 1, 4000);
  assert.ok(jump < 0.002 && bend < 0.0008, `jump ${jump}, bend ${bend}`);
  // the old ramp's value (lam * 1.05 + 0.04) between the eased ends
  for (const lam of [0.4, 0.5, 0.6]) assert.ok(Math.abs(sunSoft(lam) - (lam * 1.05 + 0.04)) < 1e-12);
  let prev = -1;
  for (const lam of steps(-1, 1, 400)) { const v = sunSoft(lam); assert.ok(v >= prev - 1e-12); prev = v; }
});

test('a soft blink eases between its levels: no frame where it jumps, and it reaches both ends', () => {
  const f = (t) => softOn(Math.sin(t * 3));
  const { jump } = roughness(f, 0, 6, 6000);
  assert.ok(jump < 0.02, `a step of ${jump}`);
  const v = steps(0, 6, 600).map(f);
  assert.ok(Math.min(...v) === 0 && Math.max(...v) === 1);
  // it is on about half the time, as the hard blink was
  assert.ok(Math.abs(v.filter((x) => x > 0.5).length / v.length - 0.5) < 0.03);
});

test('the station\'s lamps ease too: the slot lights trade by turns and the beacons ease, never jumping a frame', () => {
  const lamp = (tag) => ({ tag, c: [200, 200, 200], i: 0 });
  const lum = (p, t) => lampColor(p, t)[0];
  for (const tag of ['slotL', 'slotR', 'beacon']) {
    const { jump } = roughness((t) => lum(lamp(tag), t), 0, 8, 8000);
    assert.ok(jump < 4, `${tag}: a step of ${jump} (of 200)`);
  }
  // the slot's two sides trade: together always 1.3 lamps' worth (0.3 each at the dimmest, the rest traded)
  for (const t of [0.1, 0.3, 1.2, 2.2]) assert.ok(Math.abs(lum(lamp('slotL'), t) + lum(lamp('slotR'), t) - 260) < 1e-9);
});

test('the dither offset: ordered, within half a level either way, and averaging to nothing', () => {
  let sum = 0;
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const b = bayer(x, y); assert.ok(b > -0.5 && b < 0.5); sum += b; }
  assert.ok(Math.abs(sum) < 1e-9);
  assert.equal(bayer(5, 6), bayer(1, 2));
});

test('the light pool on a built deck is feathered: rings from the deck\'s own dimness in to the pool\'s color, each wider and dimmer', () => {
  for (let i = 1; i < POOL_RINGS.length; i++) { assert.ok(POOL_RINGS[i][0] < POOL_RINGS[i - 1][0]); assert.ok(POOL_RINGS[i][1] > POOL_RINGS[i - 1][1]); }
  assert.equal(POOL_RINGS[POOL_RINGS.length - 1][1], 1);
  assert.ok(POOL_RINGS[0][1] <= 0.25, 'the outermost ring is no brighter than the deck beside it');
  // no step between rings above a fifth of the pool's color: the outer one to the first, the rest in a few levels
  for (let i = 1; i < POOL_RINGS.length; i++) assert.ok(POOL_RINGS[i][1] - POOL_RINGS[i - 1][1] <= 0.2);
});

test('the shader\'s functions are the same as these (the card is given them as text)', () => {
  for (const name of ['lsSmooth', 'lsSoftOn', 'lsSunSoft']) assert.ok(GLSL_LIGHT.includes(name));
  // the toe and the shoulder 0.3 wide, as sunSoft has them
  assert.ok(GLSL_LIGHT.includes('T = 0.3') && GLSL_LIGHT.includes('lam * 1.05 + 0.04'));
});
