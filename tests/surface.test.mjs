// Down on a world: only a deliberate launch takes a ship up (off a pad, off the ground), the altitude reads to the
// gear (0 as it touches down), and the ground's grain lies over its colors close up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, data } from './helpers.mjs';
import { systemScene, solid, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround, placeOnPad, altitude } from '../src/flight/craft.js';
import { grainFor, GRAIN } from '../src/flight/grain.js';
import { Raster } from '../src/walk/raster.js';
import { KEY_DEFAULTS } from '../src/ui/controls.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const s = fresh('surface-tests'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 3e6);
const world = sc.bodies.find((b) => b.kind !== 'star' && solid(b) && b.relief > 0);

test('landed or docked, the throttle and the thrusters do nothing: only a launch takes it up', () => {
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, world.id, [0.3, 0.5, 0.8], [1, 0, 0]);
  assert.equal(c.mode, 'landed');
  c.throttle = 1;
  for (let i = 0; i < 20; i++) flyStep(sc, c, { ...I, up: 1 }, 0.05);
  assert.equal(c.mode, 'landed', 'W and R left it where it was');
  flyStep(sc, c, { ...I, launch: true }, 0.05);
  assert.equal(c.mode, 'normal', 'the launch lifts it off');
  if (sc.station) {
    const d = makeCraft('ship', [0, 0, 0]);
    placeOnPad(sc, d, 1);
    d.throttle = 1;
    for (let i = 0; i < 20; i++) flyStep(sc, d, { ...I, up: 1 }, 0.05);
    assert.equal(d.mode, 'docked');
    flyStep(sc, d, { ...I, launch: true }, 0.05);
    assert.equal(d.mode, 'normal');
  }
  assert.deepEqual(KEY_DEFAULTS['ship.launch'], ['shift+l']);
});

test('the altitude reads to the gear: 0 standing on it, and the height of the gap above it', () => {
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, world.id, [0.6, -0.2, 0.7], [1, 0, 0]);
  assert.ok(Math.abs(altitude(sc, c).alt) < 1e-9);
  c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 0.05);
  assert.ok(Math.abs(altitude(sc, c).alt - 0.05) < 1e-9);
});

test("the ground's grain: a tiling detail about its color, made once a kind of world, drawn as tint times grain", () => {
  for (const t of ['rocky', 'icy', 'earth_like', 'high_metal']) {
    const g = grainFor(t);
    assert.equal(g, grainFor(t));
    assert.equal(g.data.length, GRAIN * GRAIN);
    const mean = g.data.reduce((a, v) => a + v, 0) / g.data.length;
    assert.ok(mean > 112 && mean < 144, `${t}: about the color as it is (${mean})`);
    assert.ok(Math.min(...g.data) >= 40 && Math.max(...g.data) <= 230);
  }
  // the raster lays it over a color: a texel of 128 is the tint itself, 64 half of it
  const R = new Raster(8, 8);
  R.beginBasis([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const det = { w: 2, h: 1, data: new Uint8Array([128, 64]) };
  R.poly([[2, -50, -50], [2, 50, -50], [2, 50, 50], [2, -50, 50]], [[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001]], { detail: det, tint: [200, 100, 40] });
  const px = R.color[4 * 8 + 4];
  assert.deepEqual([px & 255, (px >>> 8) & 255, (px >>> 16) & 255], [200, 100, 40]);
});
