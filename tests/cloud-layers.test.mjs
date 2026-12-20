// The ten genera in three layers (src/flight/weather.js, gpu-cloud-wx-glsl.js, gpu-cloud-layers-glsl.js, gpu-sea-draw.js): the weather model's rules, the front sequence, the city's tie to the same rule, the
// block's slots, the gates, the shader's structure (the layers, the half-size march, the depth-aware upsample, the halo, the empty-space skip), and the map's height code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WX, GENERA, LAYER_OF, genusMix, lclOf, tropopauseOf, windOf, rainOfMix, skyOfFront, dominantOf } from '../src/flight/weather.js';
import { WX_LIB } from '../src/flight/gpu-cloud-wx-glsl.js';
import { SEA_FS_CLOUDL, SEA_FS_CLOUDL_UP, SEA_FS_WXDBG } from '../src/flight/gpu-cloud-layers-glsl.js';
import { CLOUD3D_LIB } from '../src/flight/gpu-cloud3d-lib-glsl.js';
import { SEA_FS_CLOUD3D } from '../src/flight/gpu-cloud3d-glsl.js';
import { cloud3dSlots, volK, volKLayers, totalDeck, coverMean } from '../src/flight/gpu-cloud3d.js';
import { gpuCloudLayers } from '../src/render/gpu/context.js';
import { SH, SEA_FLOATS } from '../src/flight/gpu-sea.js';
import { heightCode, heightCodeM, HEIGHT_CODES } from '../src/flight/gpu-ocean.js';
import { climateOf as cityClimate, frontAt, skyAt, conditionsAt, SLOT } from '../src/city/conditions.js';

test('ten genera in three layers', () => {
  assert.equal(GENERA.length, 10);
  const n = (l) => GENERA.filter((g) => LAYER_OF[g] === l).length;
  assert.deepEqual([n('low'), n('mid'), n('high')], [4, 3, 3]);
  const m = genusMix(0.5);
  for (const g of GENERA) assert.ok(m[g] >= 0 && m[g] <= 1, g);
});

test('a warm front\'s sequence: cirrus, then cirrostratus, then altostratus, then nimbostratus as the system deepens', () => {
  const peak = (g) => { let b = 0, bs = 0; for (let s = 0; s <= 1.0001; s += 0.01) { const v = genusMix(s, 0.8, 0.2)[g]; if (v > bs + 1e-9) { bs = v; b = s; } } return { at: b, v: bs }; };
  const ci = peak('cirrus'), cs = peak('cirrostratus'), as = peak('altostratus'), ns = peak('nimbostratus');
  assert.ok(ci.at < cs.at && cs.at < as.at && as.at < ns.at, `${ci.at} ${cs.at} ${as.at} ${ns.at}`);
  assert.ok(ci.v > 0.5 && cs.v > 0.5 && as.v > 0.5 && ns.v > 0.9);
  // clear air: none of the frontal genera
  const clear = genusMix(0.02, 0.5, 0.4);
  for (const g of ['cirrus', 'cirrostratus', 'altostratus', 'nimbostratus', 'cumulonimbus']) assert.ok(clear[g] < 0.05, g);
  assert.ok(clear.cumulus > 0.1, 'unstable air under a clear sky has its fair-weather cumulus');
});

test('stable humid air is stratus, unstable is stratocumulus and cumulus; the lee has lenticular altocumulus; dry air has few clouds', () => {
  const stable = genusMix(0.2, 0.9, 0.05), unstable = genusMix(0.2, 0.9, 0.8), dry = genusMix(0.2, 0.1, 0.6);
  assert.ok(stable.stratus > stable.stratocumulus && unstable.stratocumulus > unstable.stratus);
  assert.ok(unstable.cumulus > stable.cumulus);
  assert.ok(genusMix(0.2, 0.7, 0.2, 0, 1).altocumulus > genusMix(0.2, 0.7, 0.2, 0, 0).altocumulus + 0.3);
  assert.ok(genusMix(0.2, 0.7, 0.2, 1).nimbostratus > genusMix(0.2, 0.7, 0.2, 0).nimbostratus + 0.2, 'the windward slope lifts');
  const sum = (m) => GENERA.reduce((a, g) => a + m[g], 0);
  assert.ok(sum(dry) < sum(unstable) * 0.6);
});

test('a cold front\'s cumulonimbus is inside the deep system and an ice world has more high cloud; a thick air is one total deck', () => {
  const m = genusMix(0.8, 0.8, 0.7);
  assert.ok(m.cumulonimbus > 0.3 && genusMix(0.05, 0.8, 0.7).cumulonimbus < 0.02);
  assert.ok(genusMix(0.3, 0.5, 0.2, 0, 0, 1).cirrus > genusMix(0.3, 0.5, 0.2, 0, 0, 0).cirrus * 1.3);
  const deck = genusMix(0, 1, 0.05, 0, 0, 0, 1);
  assert.ok(deck.nimbostratus > 0.95 && deck.altostratus > 0.5);
});

test('the lifting level: lower in humid air, higher where it is dry or the day heats it, lowered on a windward slope', () => {
  assert.ok(lclOf(0.95) < lclOf(0.5) && lclOf(0.5) < lclOf(0.1));
  assert.ok(lclOf(0.4, 1) > lclOf(0.4, 0) && lclOf(0.4, 0, 1) < lclOf(0.4, 0, 0));
  assert.ok(lclOf(0.99) >= WX.lcl.min && lclOf(0) <= WX.lcl.max);
});

test('the tropopause and the winds: high in the tropics, the high winds stronger and turned (shear)', () => {
  assert.ok(tropopauseOf(0) > tropopauseOf(0.9) + 2000);
  const lo = windOf(0.7, 'low'), hi = windOf(0.7, 'high');
  assert.ok(Math.hypot(hi.u, hi.v) > Math.hypot(lo.u, lo.v) * 1.6);
  assert.ok(Math.abs(Math.atan2(hi.v, hi.u) - Math.atan2(lo.v, lo.u)) > 0.3, 'turned: the cirrus does not run with the low deck');
  assert.ok(windOf(0.1).u < 0 && windOf(0.7).u > 0, 'trades and westerlies');
  assert.ok(windOf(0.7).u * windOf(-0.7).u > 0, 'the same sense in both hemispheres');
});

test('the city\'s sky is the same rule: a rain front is nimbostratus and rains, a storm is cumulonimbus, a fog front is stratus, no front is fair', () => {
  const rain = skyOfFront({ kind: 'rain', k: 0.8 }), storm = skyOfFront({ kind: 'storm', k: 0.9 }), fog = skyOfFront({ kind: 'fog', k: 0.8 }), fair = skyOfFront(null);
  assert.equal(dominantOf(rain.mix), 'nimbostratus'); assert.equal(dominantOf(storm.mix), 'cumulonimbus');
  assert.equal(dominantOf(fog.mix), 'stratus');
  assert.ok(rain.rain > 0.6 && storm.rain > 0.6 && fog.rain < 0.2 && fair.rain < 0.05);
  assert.ok(rainOfMix(genusMix(0.9, 0.8, 0.3)) > 0.6 && rainOfMix(genusMix(0.1, 0.5, 0.3)) < 0.05);
});

test('the city\'s own conditions agree with the sky over it, over a whole climate\'s clock', () => {
  const cl = cityClimate({ seed: 'wx-test', lat: 48, star: { cls: 'G' }, atmosphere: 'thick' });
  let rainy = 0, agree = 0;
  for (let t = 0; t < SLOT * 120; t += 97) {
    const c = conditionsAt(cl, t, 12), sky = skyAt(cl, t);
    if (c.rain > 0.3) { rainy++; if (sky.rain > 0.3) agree++; }
    if (c.rain === 0 && !frontAt(cl, t)) assert.ok(sky.rain < 0.1, 'no front, no rain from the sky');
    if (c.rain > 0.3) assert.ok(Math.abs(sky.rain - c.rain) < 0.5, `rain ${c.rain.toFixed(2)} sky ${sky.rain.toFixed(2)}`);
  }
  assert.ok(rainy > 20, 'the test saw rain');
  assert.equal(agree, rainy, 'wherever the city rains, the sky over it is a raining one');
});

test('the block\'s slots: CLV3 holds the layers switch, the terrain\'s meters a code, the ice and the total deck; the fade reaches up to the handoff', () => {
  const body = { R: 6371, seed: 3, b: { type: 'earth_like', atmosphere: 'thick' } };
  const clim = { relKm: 8.5, h: new Float32Array(10) };
  const tex = { clouds: new Uint8ClampedArray(384 * 192).fill(40), clim };
  const s = cloud3dSlots(body, 5000, 40, tex, 96, true);
  assert.equal(s.length, 16);
  assert.ok(Math.abs(s[12] - 0.25) < 1e-9 && Math.abs(s[13] - 0.3125) < 1e-9 && Math.abs(s[15] - 0.5) < 1e-9, 'the drifts as turns: a quarter of the map at the surface rate, the high winds twice that');
  assert.equal(s[8], 1); assert.ok(Math.abs(s[9] - (8500 / HEIGHT_CODES)) < 1e-9); assert.equal(s[10], 0); assert.equal(s[11], 0);
  assert.equal(cloud3dSlots(body, 5000, 40, tex, 0, false)[8], 0);
  assert.equal(cloud3dSlots({ ...body, b: { type: 'icy', atmosphere: 'thick' } }, 5000, 40, tex, 0, true)[10], 1);
  assert.equal(cloud3dSlots(body, 5000, 40, { clouds: new Uint8ClampedArray(384 * 192).fill(230) }, 0, true)[11], 1);
  assert.ok(totalDeck({ clouds: new Uint8ClampedArray(100).fill(200) }) && !totalDeck(tex) && coverMean(null) === 0);
  assert.equal(volKLayers(20000), 1); assert.equal(volKLayers(300000), 0);
  assert.ok(volKLayers(150000) > 0.05 && volKLayers(150000) < 0.8 && volK(150000) === 0 || volK(150000) < volKLayers(150000), 'the layers reach higher than the old deck');
  assert.ok(volKLayers(299000) < 0.01, 'no step at the handoff');
  const eps = []; for (let H = 20000; H <= 300000; H += 5000) eps.push(volKLayers(H)); for (let i = 1; i < eps.length; i++) assert.ok(eps[i] <= eps[i - 1] + 1e-9 && eps[i - 1] - eps[i] < 0.12, 'smooth and monotone');
});

test('the gate: ?cloudlayers=low is the old deck; the default is the layers', () => {
  assert.equal(gpuCloudLayers(''), true); assert.equal(gpuCloudLayers('?cloud3d=low'), true);
  assert.equal(gpuCloudLayers('?cloudlayers=low'), false); assert.equal(gpuCloudLayers('?skipmenu=1&cloudlayers=0'), false); assert.equal(gpuCloudLayers('?cloudlayers=all'), true);
});

test('the map\'s alpha is the terrain\'s height code', () => {
  const tex = { clim: { h: Float32Array.from([-0.3, 0, 0.0001, 0.5, 1, 9]), relKm: 8 } };
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => heightCode(tex, k)), [0, 0, 1, 100, 200, 255]);
  assert.equal(heightCode({}, 0), 0); assert.equal(heightCodeM(tex), 8000 / HEIGHT_CODES); assert.equal(heightCodeM(null), 0);
});

test('the shaders: all ten genera, the weather\'s tiers, the empty-space skip, the half-size march and the upsample, the halo, the light march; the old deck\'s program is untouched', () => {
  for (const k of ['wxBroad', 'wxFine', 'wxDens', 'wxLevels', 'wxGap', 'wxAnvil', 'wxTauAbove', 'c3SunLitL', 'cbCells']) assert.ok(WX_LIB.includes(k), k);
  for (const g of ['stratus', 'stratocumulus', 'cumulus', 'cumulonimbus', 'nimbostratus', 'altocumulus', 'altostratus', 'cirrus', 'cirrocumulus', 'cirrostratus', 'anvil']) assert.ok(new RegExp(g, 'i').test(WX_LIB), g);
  assert.ok(/uS\[SH_CLV3\]/.test(WX_LIB) && SH.CLV3 > SH.CLV2 && SEA_FLOATS > 0);
  assert.ok(CLOUD3D_LIB.includes('c3SunLitX') && CLOUD3D_LIB.includes('c3SunLitL'));
  assert.ok(/uniform float uScl/.test(SEA_FS_CLOUDL) && /fcen = \(floor\(gl_FragCoord\.xy\) \+ 0\.5\) \* uScl/.test(SEA_FS_CLOUDL), 'the march is at a scale');
  assert.ok(/wxGap\(w, h\)/.test(SEA_FS_CLOUDL) && /wxLevels\(w, h\)/.test(SEA_FS_CLOUDL), 'empty space is skipped by the levels');
  assert.ok(/T < 0\.03/.test(SEA_FS_CLOUDL) && /nf >= steps/.test(SEA_FS_CLOUDL), 'bounded, early out');
  assert.ok(/WX_HALO/.test(SEA_FS_CLOUDL) && /tauIce/.test(SEA_FS_CLOUDL), 'the veil\'s halo');
  assert.ok(/taps/.test(SEA_FS_CLOUDL) && /aoTau/.test(SEA_FS_CLOUDL), 'a light march and an ambient tap');
  assert.ok(/texelFetch\(uCh/.test(SEA_FS_CLOUDL_UP) && /exp\(-min\(rd, 1\.0\)/.test(SEA_FS_CLOUDL_UP) && /gl_FragDepth = iz/.test(SEA_FS_CLOUDL_UP), 'a depth-aware upsample in two modes');
  assert.ok(/uPack/.test(SEA_FS_WXDBG));
  assert.ok(/C3_ZMIN/.test(SEA_FS_CLOUD3D) && !/wxLevels\(w, h\)/.test(SEA_FS_CLOUD3D), 'the old deck\'s march is the old one');
  assert.ok(!/\b(float|vec\d|int)\s+patch\b/.test(WX_LIB + SEA_FS_CLOUDL + SEA_FS_CLOUDL_UP + SEA_FS_WXDBG), 'no reserved words');
});
