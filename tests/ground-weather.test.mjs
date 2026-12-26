// Unified terrain stage 4, the weather on the ground (src/flight/wx-here.js, gpu-wx-ground-glsl.js, gpu-precip.js; README "The weather on the ground"): what falls follows the clouds' own field and
// the temperature, worlds without a water cycle get none, methane worlds their own, the ground's wet and snow come from the column's history and are a function of the place and the moment, and clear
// dry weather asks nothing of the card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene, atLatLon, relief, toBody, v3 } from '../src/flight/world3d.js';
import { bodyTexture } from '../src/render/celestial.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { genusMix } from '../src/flight/weather.js';
import { wxColumn, groundWeather, weatherKindOf, KIND, snowShare, tempHere, wxUniforms, wxActive, PRECIP, detailN, c3n3, hash3 } from '../src/flight/wx-here.js';
import { precipFrame, PRECIP_LAYERS, PRECIP_VS, PRECIP_FS, GLASS_FS } from '../src/flight/gpu-precip.js';
import { WXG_DECL, WXG_LIB, setFrameWx, frameWxNow } from '../src/flight/gpu-wx-ground-glsl.js';
import { groundFS } from '../src/flight/gpu-ground-glsl.js';
import { TERRAIN_FS } from '../src/flight/gpu-terrain-glsl.js';
import { MODELS_FS, MODELS_VS } from '../src/flight/gpu-models-glsl.js';

const sol = systemScene(MW1_SEED, 'real:sol', data.space, getSystem(MW1_SEED, 'real:sol', data.space).startMt);
const mavis = systemScene(MW1_SEED, 'mw1:-1.0.0.11', data.space, 0);
const earth = sol.byId.earth, etex = bodyTexture(earth.b, sol.texSeed);
const pointAt = (i) => atLatLon(earth, Math.asin(2 * ((i * 0.6180339887) % 1) - 1), i * 2.399963);

test('what falls: water where there is a water cycle, methane on the cold thick airs, none elsewhere', () => {
  assert.equal(weatherKindOf(earth), KIND.water);
  assert.equal(weatherKindOf(sol.byId.mars), KIND.none, 'Mars: a thin dry air');
  assert.equal(weatherKindOf(sol.byId.venus), KIND.none, 'Venus: its rain never reaches the ground');
  assert.equal(weatherKindOf(sol.byId.titan), KIND.methane);
  assert.equal(weatherKindOf(sol.byId.jupiter), KIND.none);
  const by = (a) => Object.values(mavis.byId).find((b) => b.b && b.b.authored === a);
  assert.equal(weatherKindOf(by('nyxar')), KIND.methane);
  assert.equal(weatherKindOf(by('kelvaris')), KIND.water, 'Kelvaris: a thin air with its own water cycle (snow)');
  assert.equal(weatherKindOf(by('damian')), KIND.water);
  const none = groundWeather(sol.byId.mars, atLatLon(sol.byId.mars, 0.3, 1), 5000, { tex: bodyTexture(sol.byId.mars.b, sol.texSeed) });
  assert.equal(none.kind, KIND.none);
  assert.equal(none.rain + none.snow + none.wet + none.snowCover, 0);
});

test('rain or snow by the temperature: water freezes about 0 deg C, methane at 90.7 K', () => {
  assert.equal(snowShare(5, KIND.water), 0);
  assert.equal(snowShare(-3, KIND.water), 1);
  assert.ok(snowShare(0.5, KIND.water) > 0.2 && snowShare(0.5, KIND.water) < 0.8, 'sleet between');
  assert.equal(snowShare(93, KIND.methane), 0);
  assert.equal(snowShare(89.5, KIND.methane), 1);
  // the temperature falls with the height and toward the poles
  const n = atLatLon(earth, 0.2, 1);
  assert.ok(tempHere(earth, n, 3) < tempHere(earth, n, 0) - 15);
  assert.ok(tempHere(earth, atLatLon(earth, 1.35, 1), 0) < tempHere(earth, n, 0) - 30);
});

test('the column is the clouds\' own: nimbostratus as weather.js has it, and rain only under nimbostratus or a cumulonimbus cell', () => {
  let rained = 0;
  for (let i = 0; i < 1500; i++) {
    const n = pointAt(i), c = wxColumn(earth, etex, n, 90000 + i * 13, 0.4, 0);
    // (Earth has no weather knobs: the cover is genusMix's)
    const m = genusMix(c.sys, c.hum, c.ins, c.lift);
    assert.ok(Math.abs(m.nimbostratus - c.cNs) < 1e-9, `nimbostratus at ${i}: ${c.cNs} vs ${m.nimbostratus}`);
    if (c.rain > 0) { rained++; assert.ok(c.cNs > 0.02 || (c.cCb > 0.02 && c.cb > 0.35), `rain with no rain cloud at ${i}`); }
    if (c.cNs <= 0.02 && c.cCb <= 0.02) assert.equal(c.rain, 0);
  }
  assert.ok(rained > 50 && rained < 900, `some of the world in rain, not all of it: ${rained} of 1500`);
  // the same arguments, the same column, to the bit
  const a = wxColumn(earth, etex, pointAt(7), 12345.5, 0.3, 200), b = wxColumn(earth, etex, pointAt(7), 12345.5, 0.3, 200);
  assert.deepEqual({ ...a, parts: null }, { ...b, parts: null });
});

test('the card\'s helpers in JS: the table noise, its 3D slices and the integer hash', () => {
  for (let k = 0; k < 50; k++) {
    const x = k * 3.71 - 40, y = k * 1.13 + 7, z = Math.floor(k / 3);
    assert.ok(Math.abs(c3n3(x, y, z) - detailN(x + z * 37.7, y + z * 17.3)) < 1e-12, 'c3n3 at a whole slice is that slice');
    const h = hash3(k, -k, 811);
    assert.ok(h >= 0 && h < 1);
  }
  assert.equal(hash3(1, 2, 3), hash3(1, 2, 3));
  assert.notEqual(hash3(1, 2, 3), hash3(2, 1, 3));
});

// a place and a moment where it rains on Earth (a warm one), found by a scan of the field
function rainyPlace(want = 'rain') {
  for (let i = 0; i < 4000; i++) {
    const n = pointAt(i), t = 200000 + (i % 40) * 1800, h = Math.max(0, relief(earth, n)), c = wxColumn(earth, etex, n, t, 0.3, h * 1000);
    if (c.rain < 0.5) continue;
    const T = tempHere(earth, n, h, 0.3);
    if ((want === 'snow') !== (T < -3)) continue;
    if (want === 'rain' && T < 5) continue;
    return { n, t, h };
  }
  return null;
}

test('the ground wets in rain and dries after it; puddles fill in a heavy shower; the history is the place\'s, whatever came before', () => {
  const P = rainyPlace('rain');
  assert.ok(P, 'a rainy place on Earth');
  const Lb = toBody(earth, v3.norm(v3.mul(earth.c, -1)));
  const at = (t, cache) => groundWeather(earth, P.n, t, { tex: etex, Lb, hKm: P.h, height: (m) => Math.max(0, relief(earth, m)), cache });
  const now = at(P.t, new Map());
  assert.ok(now.rain > 0.3 && now.wet > 0.3, `raining and wet: ${JSON.stringify({ rain: now.rain, wet: now.wet })}`);
  // after it stops: find the rain's end, then the wet must fall over the next hours
  let t = P.t, cache = new Map(), g = now;
  while (g.rain > 0.02 && t < P.t + 86400) { t += 600; g = at(t, cache); }
  assert.ok(g.rain <= 0.02, 'the rain ends within a day');
  const w0 = g.wet, later = at(t + 4 * 3600, cache);
  if (later.rain <= 0.02) assert.ok(later.wet < w0, `drying: ${w0} -> ${later.wet}`);
  // path independence: a cache warmed elsewhere and at other moments gives the same ground here, to the bit
  const warm = new Map();
  for (let k = 0; k < 6; k++) groundWeather(earth, pointAt(100 + k), P.t - 5000 * k, { tex: etex, Lb, hKm: 0.2, cache: warm });
  assert.deepEqual(JSON.stringify({ ...at(P.t, warm), col: null }), JSON.stringify({ ...now, col: null }));
});

test('snow builds where it snows below freezing, and hides the ground once a few cm lie', () => {
  const P = rainyPlace('snow');
  assert.ok(P, 'a snowy place on Earth');
  const Lb = toBody(earth, v3.norm(v3.mul(earth.c, -1)));
  const g = groundWeather(earth, P.n, P.t, { tex: etex, Lb, hKm: P.h, height: (m) => Math.max(0, relief(earth, m)), cache: new Map() });
  assert.ok(g.snow > 0.3 && g.rain < 0.05, `snowing: ${g.snow}`);
  assert.ok(g.snowCm > 0, 'some lies already');
  assert.ok(g.snowCover <= 1 && g.snowCover >= 0);
  assert.equal(PRECIP.snowFull > 1, true);
});

test('clear dry weather asks nothing of the card; rain and snow do', () => {
  const clear = { kind: KIND.water, rain: 0, snow: 0, fall: 0, wet: 0, puddle: 0, snowCover: 0, overcast: 0.3 };
  const U = wxUniforms(clear, { dir: [1, 0, 0], k: 0.4 }, 1234);
  assert.ok(U.every((v) => v === 0), 'all zero: the ground\'s shaders and the models leave every pixel as it was');
  assert.equal(wxActive(U), false);
  assert.equal(precipFrame(clear, { dir: [1, 0, 0], ms: 5 }, { eyeM: [1, 2, 3], up: [0, 0, 1] }, 1234), null);
  const rain = { ...clear, rain: 0.7, fall: 0.7, wet: 0.6, puddle: 0.3, overcast: 0.9 }, R = wxUniforms(rain, { dir: [1, 0, 0], k: 0.4 }, 1234);
  assert.ok(wxActive(R) && Math.abs(R[0] - 0.7) < 1e-6 && R[7] === 0);
  const P = precipFrame(rain, { dir: [1, 0, 0], ms: 6 }, { eyeM: [6371000.5, -12.25, 300.75], up: [1, 0, 0] }, 98765.4);
  assert.deepEqual(P.layers.map((L) => L.name), ['rainNear', 'rain', 'far']);
  for (const L of P.layers) {
    assert.ok(L.n > 0 && L.n <= PRECIP_LAYERS[L.name].max);
    for (let c = 0; c < 4; c++) for (let k = 0; k < 3; k++) assert.ok(L.shift[c * 4 + k] >= 0 && L.shift[c * 4 + k] <= L.side, 'the lattice\'s offsets small, for the card\'s float32');
  }
  const S = precipFrame({ ...clear, snow: 0.8, fall: 0.8 }, { dir: [0, 1, 0], ms: 3 }, { eyeM: [0, 0, 6371000], up: [0, 0, 1] }, 50);
  assert.deepEqual(S.layers.map((L) => L.name), ['snowNear', 'snow']);
  assert.ok(S.layers[0].shift[3] < 1.5, 'snow falls slowly');
  // methane rain: big slow drops, the tholins' stain
  const M = precipFrame({ ...rain, kind: KIND.methane }, { dir: [1, 0, 0], ms: 0.5 }, { eyeM: [0, 0, 2600000], up: [0, 0, 1] }, 50, 0.5, 1.35);
  assert.ok(M.layers[0].shift[3] < 2.5 && M.layers[0].col[0] > M.layers[0].col[2]);
  assert.ok(wxUniforms({ ...rain, kind: KIND.methane }, null, 0)[7] === 1);
});

test('the shaders: every pass reads the weather through a guard that leaves clear dry weather alone', () => {
  for (const [name, src] of [['near ground', groundFS(false)], ['near ground (effects)', groundFS(true)], ['unified surface', TERRAIN_FS]]) {
    assert.ok(src.includes('uniform vec4 uWx0') && src.includes('wxSurface(') && src.includes('wxSheen('), `${name} has the weather`);
  }
  assert.ok(WXG_LIB.includes('if (!wxGroundOn()) return c;') && WXG_LIB.includes('if (w <= 0.0) return tint;'));
  assert.ok(WXG_DECL.includes('uWx3'));
  assert.ok(MODELS_FS.includes('glassWater(') && MODELS_VS.includes('uGlass.x + uGlass.y > 0.0'), 'the glass\'s water only where the glass has some');
  assert.ok(PRECIP_VS.includes('gl_InstanceID') && PRECIP_FS.includes('zDecode') && GLASS_FS.includes('>= 999.0'), 'the rain by the frame\'s depth; the glass\'s water off the cockpit\'s own pixels');
  setFrameWx(new Float32Array(16).fill(1)); assert.equal(frameWxNow()[0], 1);
  setFrameWx(null); assert.ok(frameWxNow().every((v) => v === 0));
});
