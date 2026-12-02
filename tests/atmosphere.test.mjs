// A gas giant's air (atmosphere.js, from Codex's reference model): 1 bar at the world's radius, thinner above and
// denser below, wind continuous across the date line, drag that opposes motion through the air and never overshoots,
// Mavis 1102's own weather, and the wind as a body-fixed vector square to the up where it blows level.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleAir, airAt, airDrag, overPressure, weatherOf, MAVIS_WEATHER, PA_PER_BAR, DEEP_KM } from '../src/flight/atmosphere.js';
import { v3, atLatLon } from '../src/flight/world3d.js';

const W = MAVIS_WEATHER, g = 26.8;

test('one bar at the reference radius; thinner above, denser and hotter below, to the deepest the model goes', () => {
  assert.ok(Math.abs(sampleAir(W, g, 0.3, 1, 0, 0).pressurePa - PA_PER_BAR) < 1e-6);
  let last = null;
  for (const alt of [120, 60, 20, 0, -20, -80, -DEEP_KM]) {
    const s = sampleAir(W, g, 0.3, 1, alt, 0);
    if (last) { assert.ok(s.pressurePa > last.pressurePa, `${alt} km`); assert.ok(s.density > last.density); assert.ok(s.temperatureK >= last.temperatureK); }
    last = s;
  }
  assert.deepEqual(sampleAir(W, g, 0.3, 1, -DEEP_KM - 500, 0), sampleAir(W, g, 0.3, 1, -DEEP_KM, 0), 'no deeper than the model goes');
  // the scale height follows the world's own pull
  assert.ok(sampleAir(W, 10, 0, 0, 30, 0).pressurePa > sampleAir(W, 30, 0, 0, 30, 0).pressurePa);
});

test('the wind and clouds run on across the date line', () => {
  for (const lat of [-0.2, 0.1, 0.5]) {
    const a = sampleAir(W, g, lat, Math.PI - 1e-7, 5, 1000), b = sampleAir(W, g, lat, -Math.PI + 1e-7, 5, 1000);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a.windENU[i] - b.windENU[i]) < 1e-3);
    assert.ok(Math.abs(a.clouds - b.clouds) < 1e-6);
  }
});

test('drag pulls a craft toward the air\'s own speed, and never past it', () => {
  const air = [0.05, 0, 0];
  let v = [0.4, 0.1, 0];
  for (let i = 0; i < 400; i++) {
    const r = airDrag(v, air, 0.5, 200, 0.05);
    const before = v3.len(v3.sub(v, air)), after = v3.len(v3.sub(r.velocity, air));
    assert.ok(after <= before + 1e-12, 'slower through the air');
    for (let k = 0; k < 3; k++) assert.ok(Math.sign(r.velocity[k] - air[k]) === Math.sign(v[k] - air[k]) || Math.abs(r.velocity[k] - air[k]) < 1e-12, 'never past it');
    v = r.velocity;
  }
  assert.ok(v3.len(v3.sub(v, air)) < 0.1 * v3.len(v3.sub([0.4, 0.1, 0], air)), 'nearly with the air by the end');
  assert.equal(airDrag(air, air, 1, 2000, 0.1).qPa, 0);
});

test('on Mavis 1102, the wind at a point is a body-fixed vector, level where it blows level, and Mavis 1102 has its own weather', () => {
  const body = { id: 'p4', R: 70081, g, axis: v3.norm([0.1, 0.05, 1]), basis: null, spin: 1.3, b: { authored: 'mavis' }, type: 'gas_giant', seed: 7 };
  const e1 = v3.norm(v3.cross([0, 0, 1], body.axis)); body.basis = [e1, v3.cross(body.axis, e1), body.axis];
  assert.equal(weatherOf(body), MAVIS_WEATHER);
  const n = atLatLon(body, 0.1, 0.7), a = airAt(body, v3.mul(n, body.R + 5), 0);
  assert.ok(Math.abs(a.altKm - 5) < 1e-6);
  assert.ok(v3.len(a.wind) > 0.05, 'the northern jet blowing');
  assert.ok(Math.abs(v3.dot(v3.norm(a.wind), n)) < 0.05, 'along the ground, not into it');
  // a giant without a painting gets weather of its own, the same every time
  const other = { ...body, id: 'p2', b: {}, seed: 3 };
  assert.deepEqual(weatherOf(other), weatherOf({ ...other }));
  assert.notEqual(weatherOf(other).id, MAVIS_WEATHER.id);
});

test('the hull feels the pressure only past what it\'s rated for', () => {
  assert.equal(overPressure(4 * PA_PER_BAR, 6), 0);
  assert.ok(Math.abs(overPressure(12 * PA_PER_BAR, 6) - 1) < 1e-12);
});
