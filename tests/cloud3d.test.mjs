// The clouds as a volume (src/flight/gpu-cloud3d.js, gpu-cloud3d-glsl.js, gpu-cloud3d-lib-glsl.js): the model's numbers and shapes, the gate, the cross-fade from the ball's sheet, the block's slots, the
// shader's structure (bounded, early out, one march for above, inside and below), the shade from the sun's optical depth, and the world with no sea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CL3, climateOf, volK, cloud3dSteps, columnOf, bump, bumpCdf, densityIn, sunTau, cloud3dSlots, cloudFrame, packCloudBlock, hasCloud } from '../src/flight/gpu-cloud3d.js';
import { CLOUD3D_LIB } from '../src/flight/gpu-cloud3d-lib-glsl.js';
import { SEA_FS_CLOUD3D } from '../src/flight/gpu-cloud3d-glsl.js';
import { SEA_FS_NODES, SEA_FS_MESH, SEA_FS_TOP, SEA_FS_SKY } from '../src/flight/gpu-sea-glsl.js';
import { SH, SFLAG, SEA_FLOATS } from '../src/flight/gpu-sea.js';
import { gpuCloud3dSteps } from '../src/render/gpu/context.js';
import { cloudsOf, cloudParts, cloudAt, texUV } from '../src/flight/sea-draw.js';
import { GFX, PRESETS } from '../src/render/graphics.js';
import { GpuSea } from '../src/flight/gpu-sea-draw.js';

const NOISE = (cover) => { const C = new Uint8ClampedArray(384 * 192).fill(Math.round(cover * 255)); return C; };
const clim = { base: CL3.base, thick: 1, towers: 1, tau: 1 };

test('the gate: ?cloud3d=0 is the sheet, low and high are the budgets, the setting is the default', () => {
  assert.equal(gpuCloud3dSteps(undefined, ''), 40);
  assert.equal(gpuCloud3dSteps('high', ''), 40);
  assert.equal(gpuCloud3dSteps('low', ''), 22);
  assert.equal(gpuCloud3dSteps('sheet', ''), 0);
  assert.equal(gpuCloud3dSteps('high', '?cloud3d=0'), 0);
  assert.equal(gpuCloud3dSteps('high', '?skipmenu=1&cloud3d=low'), 22);
  assert.equal(gpuCloud3dSteps('sheet', '?cloud3d=high'), 40);
  assert.equal(cloud3dSteps('low'), CL3.steps.low); assert.equal(cloud3dSteps('sheet'), 0); assert.equal(cloud3dSteps('high'), CL3.steps.high);
  assert.equal(CL3.steps.low, 22); assert.equal(CL3.steps.high, 40); // (context.js keeps the same budgets: no import of the model there)
});

test('the graphics screen has the cloud row and every preset sets it', () => {
  const row = GFX.find((r) => r.id === 'clouds3d');
  assert.ok(row && row.values.includes('sheet') && row.values.includes('low') && row.values.includes('high'));
  for (const [name, p] of Object.entries(PRESETS)) assert.ok(row.values.includes(p.clouds3d), `${name} sets a cloud quality`);
});

test('the deck owns the picture under 20 km and none of it over 120 km (the handoff\'s numbers are the sheet\'s), smoothly between', () => {
  assert.equal(volK(300000), 0); assert.equal(volK(120000), 0); assert.equal(volK(20000), 1); assert.equal(volK(500), 1);
  let prev = 0;
  for (let h = 125000; h >= 15000; h -= 2500) { const k = volK(h); assert.ok(k >= prev - 1e-12, `monotone at ${h}`); assert.ok(k - prev < 0.12, `no jump at ${h}: ${k - prev}`); prev = k; }
});

test('the column\'s opacity from above is the sheet\'s cover: tau = -ln(1 - 0.985 a), so the volume is the sheet seen from far up', () => {
  for (const a of [0.1, 0.35, 0.6, 0.9, 1]) {
    const col = columnOf(a, 0, 0, clim);
    assert.ok(col);
    assert.ok(Math.abs(1 - Math.exp(-col.tau) - CL3.tauK * a) < 1e-9, `a ${a}`);
    // the density integrates (to the bump's own integral, 1) over the layer: the column's optical depth is tau
    let sum = 0; const n = 400;
    for (let i = 0; i < n; i++) sum += densityIn(col, col.zB + ((i + 0.5) / n) * col.th) * (col.th / n);
    assert.ok(Math.abs(sum - col.tau) < 0.01 * col.tau, `a ${a}: ${sum} vs ${col.tau}`);
  }
  assert.equal(columnOf(0, 0, 0, clim), null, 'no cover, no column');
  assert.equal(columnOf(0.002, 0, 0, clim), null);
});

test('the bump and its integral agree, and both kinds integrate to one', () => {
  for (const fc of [0, 0.5, 1]) {
    let s = 0; const n = 2000;
    for (let i = 0; i < n; i++) s += bump((i + 0.5) / n, fc) / n;
    assert.ok(Math.abs(s - 1) < 1e-3, `fc ${fc}: ${s}`);
    for (const x of [0.1, 0.3, 0.6, 0.9]) {
      let c = 0; const m = 1000;
      for (let i = 0; i < m; i++) c += bump(((i + 0.5) / m) * x, fc) * (x / m);
      assert.ok(Math.abs(c - bumpCdf(x, fc)) < 2e-3, `fc ${fc} x ${x}`);
    }
    assert.equal(bumpCdf(0, fc), 0); assert.ok(Math.abs(bumpCdf(1, fc) - 1) < 1e-12);
  }
  assert.ok(bump(1 / 3, 1) > bump(2 / 3, 1), 'a cumulus is heavier low');
});

test('the kinds: a stratus deck is a few hundred meters, cumulus towers stand taller by their cell, a storm\'s base is deep, a climate scales them', () => {
  const deck = columnOf(0.8, 0, 0, clim), tower = columnOf(0, 1, 0, clim, 0.5), storm = columnOf(0, 0, 1, clim), thin = columnOf(0.2, 0, 0, clim);
  assert.ok(deck.th > 600 && deck.th < 900, `deck ${deck.th}`);
  assert.ok(thin.th < deck.th);
  assert.ok(tower.th > 2000 && tower.th < 3500, `tower ${tower.th}`);
  assert.ok(columnOf(0, 1, 0, clim, 1).th > columnOf(0, 1, 0, clim, 0).th, 'the tower noise lifts the top');
  assert.ok(columnOf(0, 0.2, 0, clim).th < tower.th, 'a small cell stands lower than a big one');
  assert.ok(storm.th >= CL3.stormThick - 1);
  const thick = { ...clim, base: 1000, thick: 1.8, tau: 1.4 };
  assert.ok(columnOf(0.8, 0, 0, thick).th > deck.th * 1.7 && columnOf(0.8, 0, 0, thick).zB < deck.zB);
  assert.ok(columnOf(0, 1, 0, { ...clim, thick: 1.8, towers: 3 }).th <= CL3.maxThick);
  assert.ok(deck.zB - CL3.baseVar >= CL3.zMin && tower.zT < CL3.zMax, 'the march\'s shell holds every deck');
  assert.ok(CL3.zMin + 0 < CL3.base - CL3.baseVar + 1 && CL3.zMax >= CL3.base + CL3.baseVar + CL3.maxThick);
});

test('the shadow is the sun\'s optical depth through the volume: clear ground lit, a thick deck as dark as the sheet\'s (1 - 0.72), a thin one between, a low sun darker, the tower\'s shade longer', () => {
  const body = { R: 6371, seed: 7, b: { type: 'earth_like' }, basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  const tex = { clouds: NOISE(1) }, K = cloudsOf(body, tex);
  assert.ok(K.C);
  const up = [0.3, 0.2, 0.93]; const ul = Math.hypot(...up); const u = up.map((x) => x / ul);
  const sun = (el) => { const e = [-u[1], u[0], 0], el2 = Math.hypot(...e), ee = e.map((x) => x / el2); return [u[0] * Math.sin(el) + ee[0] * Math.cos(el), u[1] * Math.sin(el) + ee[1] * Math.cos(el), u[2] * Math.sin(el) + ee[2] * Math.cos(el)]; };
  const Ls = sun(1.2);
  const lit1 = sunTau(K, 0, ...u, ...Ls, climateOf(body), 700);
  assert.ok(lit1 >= 1 - CL3.shadowK - 1e-9 && lit1 < 0.4, `full cover: ${lit1}`);
  const clear = sunTau({ ...K, C: NOISE(0) }, 0, ...u, ...Ls, climateOf(body), 700);
  assert.equal(clear, 1);
  const half = sunTau({ ...K, C: NOISE(0.3) }, 0, ...u, ...Ls, climateOf(body), 700);
  assert.ok(half > lit1 && half < 1, `partial ${half}`);
  const low = sunTau(K, 0, ...u, ...sun(0.25), climateOf(body), 700);
  assert.ok(low <= lit1 + 1e-9, 'a low sun looks through more of it');
  assert.equal(sunTau(K, 0, ...u, ...sun(-0.2), climateOf(body), 700), 1, 'no sun, nothing to shade (the night side is dark already)');
});

test('the parts apart make cloudAt\'s own value (the union), the cumulus and the storm included', () => {
  const body = { R: 6371, seed: 11, b: { type: 'earth_like' }, basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  const tex = { clouds: Uint8ClampedArray.from({ length: 384 * 192 }, (_, i) => ((i * 37) % 200) + 20) };
  const K = { ...cloudsOf(body, tex), cu: 0.3, cuP: 0.6, cuMean: 0.2 };
  const out = [0, 0, 0], UV = [0, 0];
  for (const [tx, ty, tz] of [[0.6, 0.4, 0.69], [-0.2, 0.9, 0.38], [0.1, -0.7, 0.71]]) {
    const l = Math.hypot(tx, ty, tz), x = tx / l, y = ty / l, z = tz / l;
    texUV(x, y, z, UV);
    for (const foot of [200, 900, 5000]) {
      cloudParts(K, 3, UV[0], UV[1], x, y, z, foot, 5, out);
      const a = out[0] + out[1] - out[0] * out[1], u = a + out[2] - a * out[2];
      assert.ok(Math.abs(u - cloudAt(K, 3, UV[0], UV[1], x, y, z, foot, 5)) < 1e-12);
    }
  }
});

test('the block\'s slots: CLV and CLV2 have their own vec4s, the C3D flag its own bit, the volume\'s share by height', () => {
  assert.ok(SH.CLV >= 0 && SH.CLV2 === SH.CLV + 1 && SH.CLV < SH.LAMPS);
  const bits = Object.values(SFLAG);
  assert.equal(new Set(bits).size, bits.length);
  assert.ok(SFLAG.C3D > 0 && (SFLAG.C3D & (SFLAG.C3D - 1)) === 0);
  const s = cloud3dSlots({ b: { type: 'earth_like' } }, 5000, 40);
  assert.equal(s.length, 16); /* (16: CLV3 and CLV4 follow now: the layered weather's slots, cloud-layers.test.mjs) */ assert.equal(s[0], CL3.base); assert.equal(s[4], 40); assert.equal(s[5], 1); assert.equal(s[6], 1);
  assert.equal(cloud3dSlots({ b: { type: 'earth_like' } }, 500000, 22)[5], 0);
  assert.equal(cloud3dSlots({ b: { type: 'earth_like' } }, 5000, 22)[6], 0, 'the low quality takes no sun tap');
  assert.ok(climateOf({ b: { atmosphere: 'thick' } }).thick > 1 && climateOf({ b: { atmosphere: 'thick' } }).base < CL3.base);
});

test('the shader: one march for above, inside and below, bounded, with an early out and a coarse pass, the sheet under it, the light from the layer above and one tap', () => {
  const S = SEA_FS_CLOUD3D;
  assert.match(S, /uniform int uMode;/);
  assert.match(S, /for \(int i = 0; i < 80; i\+\+\)/, 'a hard bound on the loop');
  assert.match(S, /if \(nf >= steps\) break;/, 'and the budget\'s');
  assert.match(S, /if \(T < 0\.03\) break;/, 'early out');
  assert.match(S, /if \(!fine\) \{/, 'coarse steps over the empty');
  assert.match(S, /float tS = 1e9, zb = zDecode\(texelFetch\(uBaseZ, P, 0\)\);/, 'the frame\'s depth clips the ray');
  assert.match(S, /seaAir\(acc \/ vA/, 'the air between is the sea\'s own');
  assert.match(S, /c3Cdf\(x, c\.fc\)/, 'the light through the column above');
  assert.match(S, /fsSilver\(cs, lamE\)/);
  assert.match(S, /oColor = vec4\(\(\(1\.0 - vk\) \* sCol \* sA \+ vk \* vCol \* vA\) \/ 255\.0, A\);/, 'premultiplied: the sheet and the volume cross-faded');
  assert.ok(S.indexOf('gl_FragDepth = 1e-12;') > 0 && S.indexOf('gl_FragDepth = 1e-12;') < S.indexOf('if (uMode == 1) steps'), 'the depth is written before any return');
  assert.match(S, /if \(uMode == 1\) steps = min\(steps, 16\);/, 'the depth pass is a short march');
  assert.ok(S.includes('seaAir(uS[SH_CCOL].xyz * sh, dist, v, up, CLOUD_H, mu, lamG)'), 'the sheet is SEA_FS_TOP\'s own light and haze');
  assert.ok(S.includes(`C3_ZMIN = ${CL3.zMin}.0`) && S.includes(`C3_ZMAX = ${CL3.zMax}.0`));
});

test('the library\'s numbers are the model\'s, and the nodes\' shade, the mesh and the far sea keep the sheet\'s rule where the flag is off', () => {
  for (const [k, v] of [['C3_TAUK', CL3.tauK], ['C3_ERODE', CL3.erode], ['C3_STRATMIN', CL3.stratMin], ['C3_CUTOP', CL3.cuTop], ['C3_STORMTH', CL3.stormThick], ['C3_SHADOWK', CL3.shadowK]]) assert.ok(CLOUD3D_LIB.includes(`${k} = ${Number.isInteger(v) ? v + '.0' : v}`), k);
  assert.ok(CLOUD3D_LIB.includes(`float[4](${CL3.tapZ.map((x) => x + '.0').join(', ')})`));
  assert.ok(CLOUD3D_LIB.includes(`float[4](${CL3.tapDz.map((x) => x + '.0').join(', ')})`));
  assert.match(SEA_FS_NODES, /\(fl & SF_C3D\) != 0 \? s3 : 1\.0 - 0\.72 \* cloudAt\(/); assert.match(SEA_FS_NODES, /\? c3SunLitX\(q, L, max\(foot0, SHADE_FOOT\)\) : 1\.0;/); // (c3SunLitX: the layered weather's or the old deck's shade by CLV3.x, gpu-cloud3d-lib-glsl.js) (changed by the D3D work: worked out in shade3dAt, passed in as s3)
  for (const src of [SEA_FS_NODES, SEA_FS_MESH, SEA_FS_TOP, SEA_FS_SKY, SEA_FS_CLOUD3D]) assert.ok(src.includes('struct C3Col'), 'one library everywhere');
  // the old sheet pass and underside are untouched (the fallback is the exact old picture)
  assert.match(SEA_FS_TOP, /cloudAt\(fuv\.x, fuv\.y, tm, dist \/ FOC, 5\)/);
});

test('the sea\'s air has the ball\'s forward-scattered light (fsBack): the low-sun step at the handoff', () => {
  assert.match(SEA_FS_TOP, /fsBack\(FSD, dot\(v, L\), m1 \* m1 \* m1, lamG\) \* wOrb/);
  assert.match(SEA_FS_TOP, /mix\(uS\[SH_RIM\]\.xyz, FS_TINT, FS_TINTK\) \* wb/);
});

test('the frames: a quality of 0 is no volume, the sheet or the sea\'s own underside draws', () => {
  const st = (F, o) => GpuSea.prototype.cloud3dSteps.call({ cloud3d: {} }, F, o);
  assert.equal(st({ clouds: true, atmo: 0.5 }, { post: { cloud3d: 'high' } }), 40);
  assert.equal(st({ clouds: true, atmo: 0.5 }, { post: { cloud3d: 'low' } }), 22);
  assert.equal(st({ clouds: true, atmo: 0.5 }, { post: { cloud3d: 'sheet' } }), 0);
  assert.equal(st({ clouds: false, atmo: 0.5 }, { post: { cloud3d: 'high' } }), 0, 'no clouds');
  assert.equal(st({ clouds: true, atmo: 0 }, { post: { cloud3d: 'high' } }), 0, 'no air, no clouds');
  assert.equal(GpuSea.prototype.cloud3dSteps.call({ cloud3d: null }, { clouds: true, atmo: 1 }, null), 0, 'a card that would not build it');
});

test('a world with clouds and no sea: its frame and block carry what the pass reads, the eye\'s up the right way', () => {
  const basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const body = { R: 3390, seed: 5, b: { type: 'rocky', atmosphere: 'thin' }, basis, seas: false };
  const tex = { clouds: NOISE(0.6) };
  assert.ok(hasCloud(body, tex)); assert.ok(!hasCloud(body, { clouds: null }));
  const eyeB = [0, 0, 3390 + 1.5], fB = [1, 0, 0], rB = [0, -1, 0], uB = [0, 0, 1], Lb = [0.6, 0, 0.8];
  const F = cloudFrame({ focal: 250, scale: 1 }, { body, eyeB, fB, rB, uB, Lb, tex, atmo: 0.4, skyC: [90, 120, 190], skyA: 0.6, CC: [235, 235, 240], mt: 0, cloudOff: 0, airD: 30 });
  assert.ok(Math.abs(F.H - 1500) < 1e-6 && F.clouds && !F.above);
  assert.ok(Math.abs(F.cf[2]) < 1e-9 && Math.hypot(F.cf[0], F.cf[1]) > 0.999, 'looking along the ground');
  assert.ok(Math.abs(F.cu[2] - 1) < 1e-9, 'the camera\'s up is the eye\'s up');
  assert.ok(Math.abs(F.L[2] - 0.8) < 1e-9);
  const out = new Float32Array(SEA_FLOATS);
  packCloudBlock(F, { W: 320, H: 180, FOCAL: 250, scale: 1 }, SH, SFLAG, out, 40, SFLAG.C3D);
  const g = (j, k) => out[j * 4 + k];
  assert.equal(g(SH.VIEW, 0), 320); assert.equal(g(SH.EYE, 0), 1500); assert.equal(g(SH.EYE, 1), 3390000);
  assert.equal(g(SH.CLV2, 0), 40); assert.equal(g(SH.CLV2, 1), 1);
  const fl = g(SH.FLG, 0);
  assert.ok((fl & SFLAG.C3D) && (fl & SFLAG.CLOUDS) && (fl & SFLAG.ATMO) && !(fl & SFLAG.ABOVE));
  assert.ok(Math.abs(g(SH.SKY2, 3) - 1) < 1e-9, 'well under the deck: the sheet\'s thinning is whole');
});

test('the ground\'s shade field (gpu-clouds.js) takes the volume\'s sun optical depth when it is given the climate, the sheet\'s one tap when not', async () => {
  const { cloudShadeField } = await import('../src/flight/gpu-clouds.js');
  const body = { R: 6371, seed: 3, b: { type: 'earth_like' }, basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], spin: 0 };
  const tex = { clouds: NOISE(1) };
  const c = { body, tex, eyeB: [0, 0, 6371.2], fB: [1, 0, -0.3], rB: [0, -1, 0], uB: [0.3, 0, 1], Lb: [0.2, 0.1, 0.97], overG: 0.2, cloudOff: 0 };
  const view = { W: 320, H: 180, focal: 250 };
  const a = new Uint8Array(49 * 28), b = new Uint8Array(49 * 28);
  assert.equal(cloudShadeField(c, view, a), true);
  assert.equal(cloudShadeField({ ...c, clim: climateOf(body) }, view, b), true);
  const lo = Math.round((1 - CL3.shadowK) * 255);
  for (const f of [a, b]) { const dark = [...f].filter((v) => v < 255); assert.ok(dark.length > 100, 'there is shade'); for (const v of dark) assert.ok(v >= lo - 1, `no darker than the floor: ${v}`); }
  assert.ok(Math.abs([...a].filter((v) => v < 255).reduce((s, v) => s + v, 0) / [...a].filter((v) => v < 255).length - [...b].filter((v) => v < 255).reduce((s, v) => s + v, 0) / [...b].filter((v) => v < 255).length) < 12, 'a full overcast is as dark either way');
});
