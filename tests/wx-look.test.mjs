// The weather's look on the card (src/flight/gpu-precip.js, gpu-models-glsl.js glassWater) and the clouds' sea share (weather.js seaShareScale, gpu-cloud-wx-glsl.js wxTerrain, wx-here.js's twin):
// rain is thin streaks never shorter than a few pixels and never darkening what is behind them into specks, snow soft round flakes, the drops on glass a few pixels across; the rain's streaks as many
// as the rain is heavy; and the sea's share of the weather's column read as the share it is on terrain version 4, as it always was (the mask over 255) on versions 1 to 3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene, atLatLon } from '../src/flight/world3d.js';
import { bodyTexture } from '../src/render/celestial.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { seaShareScale, SEA_SHARE_VERSION } from '../src/flight/weather.js';
import { wxColumn, KIND } from '../src/flight/wx-here.js';
import { precipFrame, PRECIP_VS, PRECIP_FS, GLASS_FS } from '../src/flight/gpu-precip.js';
import { MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { WX_LIB as CLOUD_WX_GLSL } from '../src/flight/gpu-cloud-wx-glsl.js';
import { SH, SEA_FLOATS } from '../src/flight/gpu-sea.js';
import { GpuSea } from '../src/flight/gpu-sea-draw.js';

const sol = systemScene(MW1_SEED, 'real:sol', data.space, getSystem(MW1_SEED, 'real:sol', data.space).startMt);
const earth = sol.byId.earth, etex = bodyTexture(earth.b, sol.texSeed);

test('the sea\'s share of the weather\'s column: the mask over 255 on versions 1 to 3 (the clouds as they were), the share itself on version 4', () => {
  assert.equal(SEA_SHARE_VERSION, 4);
  for (const v of [1, 2, 3]) assert.equal(seaShareScale({ terrainVersion: v }), 1);
  assert.equal(seaShareScale({}), 1);
  assert.equal(seaShareScale({ terrainVersion: 4 }), 255);
  // the open Pacific: version 1 reads 1/255 (the quirk the clouds have always had), version 4 the whole sea, and the air over it is the more humid for it
  const n = atLatLon(earth, 0.1, -2.6), v1 = wxColumn(earth, etex, n, 9000, 0.5, 0);
  assert.ok(Math.abs(v1.parts.seaW - 1 / 255) < 1e-12, `version 1 keeps the mask over 255: ${v1.parts.seaW}`);
  try {
    earth.terrainVersion = 4;
    const v4 = wxColumn(earth, etex, n, 9000, 0.5, 0);
    assert.ok(Math.abs(v4.parts.seaW - 1) < 1e-12, `version 4: the whole sea, ${v4.parts.seaW}`);
    assert.ok(v4.hum > v1.hum + 0.2, `the marine air: ${v1.hum} -> ${v4.hum}`);
  } finally { earth.terrainVersion = 1; }
  // the card: both reads of the mask scaled by the block's slot, which the frame fills from the world's version
  assert.ok(CLOUD_WX_GLSL.includes('if (uS[SH_CLW4].x > 1.5) { sea = min(sea * uS[SH_CLW4].x, 1.0); seaW = min(seaW * uS[SH_CLW4].x, 1.0); }'));
  assert.ok(Number.isInteger(SH.CLW4) && SH.CLW4 > SH.CLW3);
  const me = { seaBlock: new Float32Array(SEA_FLOATS) }, F = { body: earth, mt: 9000, Ut: n };
  GpuSea.prototype.weatherSlots.call(me, F, null);
  assert.equal(me.seaBlock[SH.CLW4 * 4], 1);
  try { earth.terrainVersion = 4; GpuSea.prototype.weatherSlots.call(me, F, null); assert.equal(me.seaBlock[SH.CLW4 * 4], 255); } finally { earth.terrainVersion = 1; }
});

test('the rain\'s streaks as many as the rain is heavy, each as plain in a drizzle as in a downpour', () => {
  const W = (rain) => ({ kind: KIND.water, rain, snow: 0, fall: rain, wet: 0.5, puddle: 0.2, snowCover: 0, overcast: 0.8 });
  const at = (rain) => precipFrame(W(rain), { dir: [1, 0, 0], ms: 4 }, { eyeM: [6371000, 0, 0], up: [1, 0, 0] }, 5000, 0.5);
  const lo = at(0.2), hi = at(0.8);
  const near = (P) => P.layers.find((L) => L.name === 'rainNear');
  assert.ok(Math.abs(near(hi).n / near(lo).n - 4) < 0.05, 'the near streaks in proportion to the rain');
  assert.ok(near(lo).col[3] >= 0.75 * near(hi).col[3], 'a drizzle\'s streak no fainter than three quarters of a downpour\'s');
});

test('the shaders: streaks a few pixels long at the least, smooth across, light added; flakes round and soft; drops on glass several pixels across', () => {
  assert.ok(PRECIP_VS.includes('Lmin') && PRECIP_VS.includes('max(L0, Lmin)'), 'a streak never shorter than a few pixels');
  assert.ok(PRECIP_FS.includes('clamp(R + 0.5 - s, 0.0, 1.0)'), 'the line\'s share of the pixel, smooth across it');
  assert.ok(PRECIP_FS.includes('oColor = vec4(uCol.rgb * a, a * 0.33);'), 'the rain takes away only a third of its share of what is behind it');
  assert.ok(PRECIP_FS.includes('smoothstep(R + 0.8, R - 0.6, s)'), 'a flake a soft round spot');
  assert.ok(GLASS_FS.includes('float rb = 1.5 + 2.5 * h3 * h3;') && GLASS_FS.includes('>= 999.0'), 'the cockpit glass\'s drops 3 to 8 pixels across, off the cockpit\'s own pixels');
  assert.ok(MODELS_FS.includes('vec2 q = g / 0.05,'), 'the Beetle\'s glass: 5 cm cells, drops several pixels from the seat');
});
