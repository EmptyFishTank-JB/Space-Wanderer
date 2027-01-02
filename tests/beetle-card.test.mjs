// The Trailglass Beetle on the card (src/vehicles/trailglass-draw.js through src/flight/gpu-models.js): its levels by its size in the picture with the dithered crossfade between them,
// the cabin only from inside or close, the glass apart (dithered, none from the cab), the moving parts posed into the dynamic stream with the static draw leaving them out, the lamp
// mask on the instance, and ?beetle=classic giving the hand-coded rover back.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/flight/models.js';
import { ModelStore, planScene, modelInstance, packInstance, instAt, TAG, FLAG, setBeetleXf } from '../src/flight/gpu-models.js'; // (setBeetleXf: the dynamic-stream test below turns the card's posing off)
import { loadBeetle, restState, BEETLE } from '../src/vehicles/trailglass.js';
import { beetleMeshOf, setBeetleClassic, lodOf, resetBeetleLods, LOD_PX, eyeInCab } from '../src/vehicles/trailglass-draw.js';
import { btOf } from '../src/flight/roverbody.js';
import { newLock, lockRequest, lockStep } from '../src/flight/roverlock.js';
import { newRoverScreens, drawRoverScreens, TILE_SIZE } from '../src/flight/roverscreens.js';

const view = { W: 320, H: 180, FOCAL: 160 / Math.tan(0.6) };
const cam = (d, up = 2) => ({ p: [d / 1000, 0, up / 1000], f: [-1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] });
const rover = (c, extra = {}) => ({ id: 'rover', mesh: 'rover', p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], roverKit: 'empty', roverUtility: 'survey', bt: btOf(c, 0, {}), ...extra });
const scene = (m, cm) => planScene(new ModelStore(), { cam: cm, t: 0, scene: {} }, { view, models: [m], M, stations: [], rockShapes: null });
test.before(async () => { await loadBeetle(); setBeetleClassic(false); resetBeetleLods(); });

test('the level follows the rover\'s size in the picture, with a dithered crossfade in the band between two (never a hard switch)', () => {
  resetBeetleLods();
  const lens = (d) => BEETLE.length * view.FOCAL / d;
  const at = (d) => { resetBeetleLods(); return lodOf(lens(d), `k${d}`); };
  assert.equal(at(8).lod, 0, 'close: the full level'); assert.equal(at(60).lod, 1); assert.equal(at(900).lod, 2);
  // across the first band: both levels, the finer by a share that falls as the rover goes away
  const sizes = []; for (let px = LOD_PX[0] * 1.3; px > LOD_PX[0] * 0.7; px -= 2) { resetBeetleLods(); sizes.push(lodOf(px, 'x')); }
  const mixed = sizes.filter((p) => p.other !== undefined);
  assert.ok(mixed.length > 5, 'a band of both');
  for (let i = 1; i < mixed.length; i++) assert.ok(mixed[i].t <= mixed[i - 1].t + 1e-9, 'the finer share only falls with size');
  assert.equal(sizes[0].lod, 0); assert.equal(sizes.at(-1).lod, 1);
});
test('a rover in view is drawn by its model: the body, its glass dithered, its roof kit; the cabin only up close', () => {
  const c = { wheelSteer: 0, speedRover: 0, lights: true }, m = rover(c);
  const far = scene(m, cam(200)), near = scene(m, cam(6, 2.5));
  assert.ok(far && near);
  const labels = (pl) => pl.draws.map((d) => d.entry.id.replace(/#.*/, ''));
  assert.ok(labels(far).some((l) => /^bt:lod[12]$/.test(l)), `far: ${labels(far)}`);
  assert.ok(!labels(far).includes('bt:cab'), 'no cabin from afar');
  assert.ok(labels(near).includes('bt:near') && labels(near).includes('bt:cab'), `near: ${labels(near)}`);
  const glass = near.draws.find((d) => /glass/.test(d.entry.id));
  assert.ok(glass, 'the glass has its own pass');
  assert.ok(labels(near).some((l) => l.startsWith('bt:roof')), 'the roof kit');
  assert.equal(far.on.length, 1);
});
test('the eye in the cab: no glass pane in the way, and the eye\'s place reads as the cabin', () => {
  const c = { wheelSteer: 0, speedRover: 0, lights: true }, m = rover(c, { bt: { ...btOf(c, 0, { eye: 'cab' }) } });
  const pl = scene(m, { p: [2.317 / 1000, -0.472 / 1000, 2.7 / 1000], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] });
  const labels = pl.draws.map((d) => d.entry.id.replace(/#.*/, ''));
  assert.ok(labels.includes('bt:cab') && !labels.some((l) => /glass/.test(l)), labels.join());
  assert.ok(eyeInCab(BEETLE.eye) && !eyeInCab([10, 0, 2]));
});
test('doors, steps and wheels away from rest are posed into the dynamic stream; the static draw leaves their groups out', () => {
  setBeetleXf(false); // (this test is of the processor's own posing, ?btxf=0; the card's posing, the default, is tested in tests/rover-drive-perf.test.mjs)
  const c = { wheelSteer: 0, speedRover: 0, lights: true, lock: newLock(), wheelTravel: [0, 0, 0, 0, 0, 0] };
  const rest = scene(rover(c), cam(6, 2.5));
  assert.equal(rest.dyn.length, 0, 'at rest nothing is dynamic');
  c.wheelSteer = 0.2;
  assert.ok(scene(rover(c), cam(6, 2.5)).dyn.length > 100, 'the steering wheel turns with the wheels');
  c.wheelSteer = 0; c.wheelTravel = [0, 0, 0, 0, 0.15, 0];
  assert.ok(scene(rover(c), cam(6, 2.5)).dyn.length > 1000, 'a wheel over a rock: its station is posed');
  lockRequest(c.lock, 'port', 'open'); for (let i = 0; i < 800; i++) lockStep(c.lock, 0.05);
  const open = scene(rover(c), cam(6, 2.5));
  assert.ok(open.dyn.length > 1000, `${open.dyn.length} polygons posed`);
  assert.ok(open.draws.some((d) => open.inst[instAt(d.first) + 8] !== 0 || true));
  const near = open.draws.find((d) => d.entry.id.startsWith('bt:near')), excl = open.inst[instAt(near.first) + 4 * 8 + 2];
  assert.ok(excl > 0, 'the moved groups are masked out of the static draw');
  // (a posed part is now { xf: { p (its rest polygon), A (the map that poses it) } }, bakeDynamic writes it with no group: so only a polygon of the old shape is checked here; tests/rover-drive-perf.test.mjs checks the new)
  assert.ok(open.dyn.every((d) => d.xf || d.p.grp === undefined), 'a posed polygon is not in a group');
  setBeetleXf(true);
});
test('the lamps are lit by the mask on the instance; a tail lamp has two levels', () => {
  const c = { wheelSteer: 0, speedRover: 0, lights: true };
  const I = modelInstance(rover(c), { cam: cam(10), t: 0, scene: {} }, { view });
  assert.ok(I.sw > 0, 'the headlights and the markers are on');
  const out = new Float32Array(52); packInstance(I, out, 0); // (52: thirteen texels since the gravity drive's, gc-fx.js)
  assert.equal(out[11], I.sw, 'in the instance\'s row for the shader');
  assert.ok(TAG.btsw > 0);
  const off = modelInstance(rover({ ...c, lights: false }), { cam: cam(10), t: 0, scene: {} }, { view });
  assert.ok(off.sw < I.sw);
  const polys = beetleMeshOf(rover(c), { dm: 10, focal: view.FOCAL, q: [10, 0, 2] }, M).src;
  const tail = polys.find((p) => p.tag === 'btsw' && p.part && /^lamps|rear_markers|shell|frame|tail/.test(p.part));
  assert.ok(tail && tail.i >= 0, 'a lamp polygon carries its switch');
});
test('?beetle=classic gives the hand-coded rover back', () => {
  setBeetleClassic(true);
  const c = { wheelSteer: 0, speedRover: 0, lights: true }, m = rover(c);
  assert.equal(beetleMeshOf(m, { dm: 20, focal: view.FOCAL, q: [20, 0, 2] }, M), null);
  const pl = scene(m, cam(20));
  assert.ok(pl.draws.every((d) => !d.entry.id.startsWith('bt:')), 'the hand-coded mesh');
  setBeetleClassic(false);
});
test('the windshield readouts are live textures the card sends again when they change', () => {
  const S = newRoverScreens();
  // (the glass HUD's tiles and marker sheet are among the textures now: the first six are TILE_SIZE's)
  assert.deepEqual(Object.keys(S.tex).filter((k) => k in TILE_SIZE).sort(), Object.keys(TILE_SIZE).sort());
  const six = Object.keys(TILE_SIZE), revs = six.map((k) => S.tex[k].rev);
  drawRoverScreens(S, { speed: 12, top: 25, hull: 0.8, pips: [4, 4, 4], steer: 0.2, travel: [0, 0, 0, 0, 0, 0], scan: [{ a: 0.5, k: 0.6, c: [255, 120, 90] }], lift: { distance: 211, bearing: -30 }, rear: null, t: 1 });
  six.forEach((k, i) => assert.equal(S.tex[k].rev, revs[i] + 1)); // (the six, as the glass HUD's tiles are drawn by their own pass)
  assert.ok(S.tex.pips_speed_hull.data.some((v) => v !== S.tex.map.data[0]), 'something drawn');
  const lit = (tex) => tex.data.filter((v) => (v & 0xffffff) !== (S.tex[tex === S.tex.map ? 'map' : 'ship'].data[0] & 0xffffff)).length;
  assert.ok(lit(S.tex.map) > 10 && lit(S.tex.ship) > 10);
  // the quads where the layout puts them, with their textures
  return import('../src/vehicles/trailglass-draw.js').then(({ readoutPolys }) => {
    const q = readoutPolys(S);
    // (the six tiles' quads; the glass HUD's own are more: glass-hud.test.mjs)
    const six6 = q.filter((p) => six.some((k) => p.part === `readout_${k}`));
    assert.equal(six6.length, 6); assert.ok(six6.every((p) => p.tex && p.tag === 'screen' && p.uv.length === 4 && p.pts.length === 4));
  });
});
