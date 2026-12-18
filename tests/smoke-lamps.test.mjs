// The racers' lamps light the card's smoke at night (gpu-fx.js FxList.setLamps, speedcues.js, gpu-fx-glsl.js SMOKE_FS): the headlamp is kept first and the nearest others after it, up to FX.lamps,
// the lamps are eye-relative meters, a lamp out of reach is left out; the shader has the ground's cone and range. (The pixels: node tools/gpu-parity.mjs fx fxSmokeNight, docs/race-smoke/night-lamps.png.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { FxList, FX } from '../src/flight/gpu-fx.js';
import { SMOKE_FS } from '../src/flight/gpu-fx-glsl.js';
import { drawSpeedCues } from '../src/flight/speedcues.js';

const cam = { p: [0, 0, 0], f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1] };
const lamp = (x, k = 1, range = 8) => ({ p: [x / 1000, 0, 0], d: [0, 0, -1], range, k });
const list = () => { const L = new FxList(); L.begin(cam, 320, 180, 222); return L; };

test('the lamps for the smoke are eye-relative meters, the headlamp first, then the nearest, at most FX.lamps', () => {
  const L = list(), lamps = [];
  for (let i = 0; i < 12; i++) lamps.push(lamp(300 - i * 20)); // 12 underglows, 300 m out to 80 m
  lamps.push({ p: [0.004, 0.002, 0], d: [0, 1, 0], range: 150, k: 0.85 }); // the headlamp, last in the list as racesession.lamps() makes it
  L.setLamps(lamps);
  assert.equal(L.nlp, FX.lamps);
  assert.deepEqual([L.Lp[0], L.Lp[1], L.Lp[3], L.Lp[7]], [4, 2, 150, 0.85], 'the headlamp is first, in meters');
  const xs = Array.from({ length: L.nlp - 1 }, (_, i) => L.Lp[(i + 1) * 8]);
  assert.deepEqual(xs, xs.slice().sort((a, b) => a - b), 'then the nearest ones'); assert.ok(Math.max(...xs) <= 200 + 1e-6);
});

test('a lamp out of reach, off or without a direction is left out, and a new frame starts with none', () => {
  const L = list();
  L.setLamps([lamp(5000), lamp(10, 0), { p: [0, 0, 0], range: 8, k: 1 }, lamp(10)]);
  assert.equal(L.nlp, 1); L.clear(); assert.equal(L.nlp, 0); L.setLamps(null); assert.equal(L.nlp, 0);
});

test('the speed cues hand the frame\'s lamps to the card\'s list, and the smoke shader lights the puff with the ground\'s cone and range', () => {
  const L = list(); L.sun = null;
  drawSpeedCues({ cam, lamps: [lamp(12), lamp(30)], speedCues: { lines: [], puffs: [] }, post: { raceFx: true } }, { FX: L, R: { color: new Uint32Array(1), depth: new Float32Array(1) }, W: 320, H: 180, FOCAL: 222 });
  assert.equal(L.nlp, 2);
  assert.match(SMOKE_FS, /uniform vec4 uLamp\[/); assert.match(SMOKE_FS, /lsCone\(dot\(la, LB\.xyz\) \/ dl, 0\.3125, 0\.9375\)/); assert.match(SMOKE_FS, /lsRange\(/);
});
