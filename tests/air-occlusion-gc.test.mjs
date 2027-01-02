// The far ships in gravitational cruise seen from inside a giant's air (docs/air-occlusion/README.md, "The far ships in gravitational cruise"): what Node can check without a card. On the card, a ship's
// streak, a flash and the star's glare were dimmed by one ray the processor marched through their pixel (render-post.js airProbe), which is the processor's air, not the card's march: in Mavis 1102's great
// storm it let 0.83 through to a ship 300 km off where the card's air let 0.07, and the streak and its glare's starburst were drawn over the decks. Now each record carries its distance and the card's
// shaders dim every pixel of it by the air's own fog map; SpaceRenderer.oldGcAir brings the old way back. The map reaches past a grazing ray's whole way through a giant's air.
// The pictures: node tools/air-occlusion-shots.mjs --high --only mavis-storm-15,mavis-storm-72,mavis-gap-15,mavis-gap-72 [--realgpu].
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene } from '../src/flight/world3d.js';
import { SpaceRenderer, CLOUD_KM } from '../src/flight/render.js';
import { FOG, fogDist } from '../src/flight/gpu-air.js';
import { AIR_FOG } from '../src/flight/gpu-fx-glsl.js';
import { OverlayList, OV } from '../src/flight/gpu-overlays.js';
import { STREAK_VS, STREAK_FS, GLOW_VS, GLOW_FS } from '../src/flight/gpu-overlays-glsl.js';
import fs from 'node:fs';

const s0 = fresh('air-occlusion-gc'), seed = s0.space.galaxySeed, at = mavisAt(seed, data.space);
const mavis = systemScene(seed, at.systemId, data.space, 0).byId[at.bodyId];

test('the fog map reaches past a grazing ray\'s whole way through Mavis 1102\'s air, its distances no farther apart than before', () => {
  const graze = 2 * Math.sqrt(2 * mavis.R * CLOUD_KM); // (a ray just skimming the giant, in and out of the marched air)
  assert.ok(FOG.s1 >= graze * 1.2, `the map's last distance ${FOG.s1} km is past a grazing ray's ${graze.toFixed(0)} km`);
  const step = fogDist(1) / fogDist(0);
  assert.ok(step > 2.5 && step < 3.1, `the step between distances ${step.toFixed(2)} stays about what 12 to 3,000 km had (2.85)`);
});

test('the streak and glow records carry a distance for the fog map: 0 (none) unless asked', () => {
  const L = new OverlayList();
  L.begin({ p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, 320, 180, 200, 0);
  L.streak([0, 0, 5e5], [1, 0, 5e5], 1, 0.2, false, 0.6);
  L.streak([0, 0, 5e5], [1, 0, 5e5], 1, 0.2, false, 1, 500);
  assert.equal(L.S[11], 0); assert.ok(Math.abs(L.S[10] - 0.4) < 1e-12, 'what the air hides, as before');
  assert.equal(L.S[OV.floats + 11], 500); assert.equal(L.S[OV.floats + 10], 0);
  L.glow([0, 0, 1e5], 6, [255, 255, 255], 0.7);
  L.glow([0, 0, 1e5], 6, [255, 255, 255], 0.7, -1, false, 100);
  assert.equal(L.G[10], 0); assert.equal(L.G[OV.floats + 10], 100);
  L.clear(); assert.equal(L.air, null, 'a frame\'s fog map is let go of with its records');
});

test('the card\'s streak and glow shaders dim each pixel by the air\'s fog map, at the distance the record carries', () => {
  for (const [n, fs2] of [['streak', STREAK_FS], ['glow', GLOW_FS]]) {
    assert.ok(fs2.includes(AIR_FOG), `${n}: reads the fog map (gpu-fx-glsl.js AIR_FOG)`);
    assert.ok(/airFog\(vS, aT, aL\)/.test(fs2), `${n}: by the record's distance`);
    assert.ok(fs2.includes('flat in float vS;'), n);
  }
  assert.ok(STREAK_VS.includes('vS = aC.w'), 'the streak\'s distance is its record\'s float 11');
  assert.ok(GLOW_VS.includes('vS = aC.z'), 'the glow\'s is float 10');
  assert.ok(/add \*= aT/.test(STREAK_FS));
  assert.ok(/vO < 0\.5 && airFog/.test(GLOW_FS), 'the smoke laid over (vO) is not a light: left as it was');
  const draw = fs.readFileSync(new URL('../src/flight/gpu-overlays-draw.js', import.meta.url), 'utf8');
  assert.ok(draw.includes("['uAirL', AIR_UNITS.L], ['uAirT', AIR_UNITS.T]"), 'the overlays bind the map to the units the effects read it from');
  assert.ok(/list\.air && list\.air\.tL/.test(draw));
});

/** render.js overlays() on the card (gpu: true, an overlay list), in a giant's air: a fake renderer with the processor's one ray counted. */
function runOverlays(fogMap) {
  const calls = { thru: 0 }, streaks = [], glows = [];
  const OVL = { rel: (p) => p.map((x) => x * 1000), dirAt: () => [0, 0, 1e6], glow: (...a) => glows.push(a), cardBoom: false, tint: null };
  const self = {
    starAt: null, flashes: [{ p: [0, 0, 100], k: 1 }], OV: OVL, R: { depth: new Float32Array(1) },
    airFrame: { A: { through: () => { calls.thru++; return 0.83; } } }, airFog: fogMap ? { tL: {}, tT: {} } : null,
    streakLayer(o, sh) { streaks.push(sh); }, streak: () => true,
  };
  const o = { cam: { p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, scShips: [{ p: [0, 0, 300], dir: [1, 0, 0], speed: 2e6, id: 'sc-t' }], craft: null, scene: {}, booms: [] };
  SpaceRenderer.prototype.overlays.call(self, null, null, null, o, true);
  return { calls, streaks, glows, air: OVL.air };
}

test('on the card with a fog map the streaks and flashes skip the processor\'s ray and carry their distance; SpaceRenderer.oldGcAir, or no map, as before', () => {
  const now = runOverlays(true);
  assert.equal(now.calls.thru, 0, 'no processor ray marched for them');
  assert.equal(now.streaks.length, 1);
  assert.ok(Math.abs(now.streaks[0].fogKm - 300) < 1e-9, 'the streak carries its distance');
  assert.equal(now.streaks[0].seen, undefined, 'and is not dimmed twice');
  assert.equal(typeof now.streaks[0].seenLazy, 'function', 'the processor\'s ray kept for a streak that falls back to a canvas');
  assert.equal(now.glows.length, 2);
  for (const g of now.glows) { assert.ok(Math.abs(g[6] - 100) < 1e-9, 'each flash\'s glow carries its distance'); assert.equal(g[4], -1); }
  assert.ok(now.air && now.air.tL, 'the map handed to the overlay list');
  const noMap = runOverlays(false);
  assert.ok(noMap.calls.thru >= 2, 'no map this frame: the processor\'s ray, as before');
  assert.ok(Math.abs(noMap.streaks[0].seen - 0.83) < 1e-9); assert.equal(noMap.streaks[0].fogKm, undefined);
  assert.equal(noMap.air, null);
  SpaceRenderer.oldGcAir = true;
  try {
    const old = runOverlays(true);
    assert.ok(old.calls.thru >= 2, 'the switch for before pictures: the processor\'s ray');
    assert.equal(old.streaks[0].fogKm, undefined); assert.equal(old.air, null);
  } finally { SpaceRenderer.oldGcAir = false; }
});

test('a streak that falls back to a canvas (one bent by a lens) still takes the processor\'s ray, and is not drawn where nothing gets through', () => {
  const R = Object.create(SpaceRenderer.prototype);
  R.lensBends = () => false; R.R = { depth: new Float32Array(320 * 180) };
  const ops = [];
  const ctx = { set globalCompositeOperation(v) { ops.push(v); }, set globalAlpha(v) { ops.push(['a', v]); }, set fillStyle(v) { /* fine */ }, fillRect() {}, beginPath() {}, arc() {}, fill() {}, createRadialGradient: () => ({ addColorStop() {} }) };
  const o = { cam: { p: [0, 0, 0], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, scene: { bodies: [] }, t: 0 };
  const sh = { p: [0, 0, 300], dir: [1, 0, 0], speed: 2e6, fogKm: 300, seenLazy: () => 0 };
  assert.equal(R.streak(ctx, o, sh), false, 'nothing gets through: not drawn');
  assert.equal(ops.length, 0);
  const sh2 = { ...sh, seenLazy: () => 0.25 };
  try { R.streak(ctx, o, sh2); } catch { /* the canvas's glow: beyond this fake */ }
  assert.ok(ops.some((x) => Array.isArray(x) && Math.abs(x[1] - 0.25) < 1e-9), 'drawn as bright as the processor\'s ray lets it');
});
