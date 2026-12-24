// Stages W2 (looks, sky, the giants) and W3 (weather knobs, fog) of docs/worlds/kelvaris-nyxar-plan.md: what can be checked without a card. The pictures: tools/kelvaris-nyxar-shots.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED as SEED } from '../src/space/world.js';
import { systemScene, wetAt, v3 } from '../src/flight/world3d.js';
import { LOOKS, lookOf, lookCraters, liquidCover } from '../src/render/looks.js';
import { regionsOf, planeOf, edgeM } from '../src/flight/lakes.js';
import { bodyTexture, textureSeed, skyOf, rimOf, craterSpots } from '../src/render/celestial.js';
import { KNOB_ORDER, KNOB_SLOTS, GENERA, WX, weatherKnobsOf, knobMix, knobHumidity, genusMix, fogPoolOf, cloudTurns } from '../src/flight/weather.js';
import { WX_LIB, knobGlsl } from '../src/flight/gpu-cloud-wx-glsl.js';
import { SEA_FS_CLOUDL } from '../src/flight/gpu-cloud-layers-glsl.js';
import { SH } from '../src/flight/gpu-sea.js';
import { totalDeck, hasCloud } from '../src/flight/gpu-cloud3d.js';
import { ALIEN_FS, VEIL_FAR_M, veilT, airShare, alienAirOf, alienAirPlan } from '../src/flight/gpu-alien-air.js';

const sp = data.space, GAUSS = 'mw1:-1.0.0.11';
const sc = systemScene(SEED, GAUSS, sp, 1e6);
const K = sc.byId.p4k, N = sc.byId.pnm, OTHERS = ['p4', 'p4d', 'pw'].map((id) => sc.byId[id]);
const tex = (b) => bodyTexture(b.b, sc.texSeed);

test('both worlds have a look of their own: their faces, their air colors, no craters stamped in their ground', () => {
  for (const [b, name] of [[K, 'kelvaris'], [N, 'nyxar']]) {
    assert.equal(b.b.look, name);
    const L = lookOf(b.b);
    assert.deepEqual(skyOf(b.b), L.sky);
    assert.deepEqual(rimOf(b.b), L.rim);
    assert.deepEqual(craterSpots(b.b, sc.texSeed), []);
    assert.deepEqual(lookCraters(L, 1, b.b), []);
    assert.equal(wetAt(b, [1, 0, 0]), false, 'the liquid is stage W4');
  }
  const mean = (t) => [0, 1, 2].map((c) => { let s = 0; for (let k = c; k < t.data.length; k += 3) s += t.data[k]; return (s * 3) / t.data.length; });
  const [kr, , kb] = mean(tex(K)), [nr, ng, nb] = mean(tex(N));
  assert.ok(kb > kr && kr > 150, `Kelvaris is blue-white ice: ${kr} ${kb}`);
  assert.ok(nr > ng && ng > nb && nr < 190, `Nyxar is tan and amber: ${nr} ${ng} ${nb}`);
  assert.ok(N.b.look !== 'titan' && LOOKS.titan, 'Titan keeps its own');
});

test('their liquid is painted from orbit where the flight finds it: Nyxar\'s lakes and sea, Kelvaris\'s sea-ice fields', () => {
  // (the map's texture axes: x = e1, y = the pole, z = e2)
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const inMap = (b, n) => [dot(n, b.basis[0]), dot(n, b.basis[2]), dot(n, b.basis[1])];
  const texel = (t, [x, y, z]) => { const i = Math.round(((Math.atan2(z, x) / (2 * Math.PI) + 1) % 1) * 384) % 384, j = Math.round((Math.asin(y) / Math.PI + 0.5) * 191), o = (j * 384 + i) * 3; return [t.data[o], t.data[o + 1], t.data[o + 2]]; };
  for (const [b, kind] of [[N, 'lake'], [K, 'field']]) {
    assert.equal(b.b.faceSeed, b.seed, 'the face draws the same places');
    const s = textureSeed(b.b, sc.texSeed), t = tex(b);
    for (const G of regionsOf(b)) {
      assert.equal(G.kind, kind);
      const cover = liquidCover(s, b.b, ...inMap(b, G.c));
      assert.ok((kind === 'lake' ? cover.lake : cover.ice) > 0.02, `${b.name}: a region is found in its texel`);
    }
    // the biggest region shows: darker on Nyxar, bluer on Kelvaris, than the mean of the map
    const G = regionsOf(b).reduce((a, c) => (c.r > a.r ? c : a));
    assert.ok(edgeM(G, ...planeOf(b, G, G.c)) < 0);
    if (kind === 'lake') { const c = texel(t, inMap(b, G.c)); assert.ok(c[0] < 90 && c[1] < 80, `the sea is dark: ${c}`); }
  }
  // (nothing liquid where the flight has none)
  assert.deepEqual(liquidCover(textureSeed(N.b, sc.texSeed), N.b, ...inMap(N, v3.mul(N.basis[2], -1))), { lake: 0, ice: 0, open: 0 });
});

test('clouds to grow weather from, and neither sky one total deck', () => {
  for (const b of [K, N]) {
    assert.ok(hasCloud(b, tex(b)), b.name);
    assert.equal(totalDeck(tex(b)), false, `${b.name}: the haze is the air's, not the clouds'`);
  }
});

test('the knobs: Kelvaris cold and clear with ice cloud and no thunderheads; Nyxar wet at the poles, hardly any ice cloud; every other world as it was', () => {
  assert.deepEqual(KNOB_ORDER, GENERA);
  const k = weatherKnobsOf(K), n = weatherKnobsOf(N), at = (a, g) => 1 + a[KNOB_ORDER.indexOf(g)];
  assert.equal(k.length, KNOB_SLOTS * 4);
  assert.equal(at(k, 'cumulonimbus'), 0);
  assert.ok(at(k, 'cirrostratus') > 1 && at(k, 'stratus') > 1);
  assert.ok(at(n, 'cirrus') < 0.5 && at(n, 'stratus') > 1 && n[15] === 1);
  assert.ok(knobHumidity(n, 0) < -0.1 && knobHumidity(n, 0.98) > 0.15, 'a dry equator, wet poles');
  for (const b of OTHERS) {
    assert.ok(weatherKnobsOf(b).every((v) => v === 0), b.name);
    const m = genusMix(0.7, 0.8, 0.5, 0.2, 0.1, 0, 0);
    assert.deepEqual(knobMix(m, weatherKnobsOf(b), 0.3), m);
  }
  const m = genusMix(0.65, 0.8, 0.7), mk = knobMix(m, k), mn = knobMix(m, n, 0);
  assert.ok(m.cumulonimbus > 0.2 && mk.cumulonimbus === 0 && mn.cumulonimbus === 0, 'towers on Nyxar only near the poles');
  assert.ok(knobMix(m, n, 0.95).cumulonimbus > 0.1);
});

test('the card reads the same knobs: the slots in the block, each genus from its own, packed in KNOB_ORDER', () => {
  assert.deepEqual([SH.CLW1 - SH.CLW0, SH.CLW2 - SH.CLW0, SH.CLW3 - SH.CLW0], [1, 2, 3]);
  assert.equal(knobGlsl('stratus'), '(1.0 + uS[SH_CLW0].x)');
  assert.equal(knobGlsl('altostratus'), '(1.0 + uS[SH_CLW1].y)');
  assert.equal(knobGlsl('cirrostratus'), '(1.0 + uS[SH_CLW2].y)');
  const field = { cirrus: 'cCi', cirrostratus: 'cCs', cirrocumulus: 'cCc', altostratus: 'cAs', altocumulus: 'cAc', nimbostratus: 'cNs', cumulus: 'cCu', cumulonimbus: 'cCb' };
  for (const [g, w] of Object.entries(field)) assert.ok(WX_LIB.includes(`w.${w} = clamp(w.${w} * ${knobGlsl(g)}`), g);
  for (const g of ['stratus', 'stratocumulus']) assert.ok(WX_LIB.includes(`* ${knobGlsl(g)}, 0.0, 1.0)`), g);
  // (the knobs' humidity: the same sum in both)
  assert.ok(WX_LIB.includes('hum += uS[SH_CLW2].z + uS[SH_CLW3].x * (1.0 - smoothstep(0.2, 0.55, al)) + uS[SH_CLW3].y * smoothstep(0.6, 0.9, al);'));
  assert.ok(WX_LIB.includes('w.lcl *= 1.0 + uS[SH_CLW2].w;'));
  assert.ok(WX_LIB.includes('uS[SH_CLW3].w > 0.5 ? smoothstep(0.6, 0.85, al) : 1.0'), 'towers at the poles');
  assert.ok(SEA_FS_CLOUDL.includes('uS[SH_CLW3].z'), 'the fog that stays');
});

test('pooled fog of their own, and their winds: strong on Kelvaris, very weak on Nyxar', () => {
  const pk = fogPoolOf(K), pn = fogPoolOf(N);
  assert.ok(pk && pn);
  assert.ok(pk.color[2] > 200, 'ice fog is pale');
  assert.ok(pn.depth > pk.depth && pn.persist > pk.persist, 'Nyxar\'s fills deeper and stays longer');
  const base = (b, mt) => (mt * WX.wind.low * (b.period < 0 ? -1 : 1)) / (2 * Math.PI * b.R * 1000);
  assert.ok(Math.abs(cloudTurns(K, 1e5) / base(K, 1e5) - 1.8) < 1e-9);
  assert.ok(Math.abs(cloudTurns(N, 1e5) / base(N, 1e5) - 0.25) < 1e-9);
  for (const b of OTHERS) assert.equal(cloudTurns(b, 1e5), base(b, 1e5), b.name);
});

test('the giants in the sky: the size and place the orbits give', () => {
  // Mavis from Kelvaris about 35 degrees across, its rings about 108; the outer giant from Nyxar about 14, rings 30
  for (const [moon, giant, disc, rings] of [[K, 'p4', 33, 108], [N, 'pn', 13.7, 30]]) {
    const G = sc.byId[giant], d = v3.len(v3.sub(G.c, moon.c)), deg = (r) => (2 * Math.asin(r / d) * 180) / Math.PI;
    assert.ok(Math.abs(deg(G.R) - disc) < 2.5, `${moon.name}: ${deg(G.R)}`);
    assert.ok(Math.abs(deg(G.R * G.b.ring.outer) - rings) < 5, `${moon.name} rings: ${deg(G.R * G.b.ring.outer)}`);
  }
});

test('the veil: the sky in front of what is beyond, dimmed by the haze, never to nothing; only on these two worlds, and only in their air', () => {
  const V = alienAirOf(N).veil, T = alienAirOf(K).veil;
  assert.ok(veilT(V, 1, 1) < veilT(T, 1, 1), 'Nyxar\'s haze hides more');
  assert.ok(veilT(V, 0.5, 1) < 0.5 && veilT(V, 0.5, 1) >= V.floor, `softly through the haze: ${veilT(V, 0.5, 1)}`);
  assert.ok(Math.abs(veilT(V, -0.2, 1) - V.floor) < 1e-9, 'always shows');
  assert.equal(veilT(V, 0.5, 0), 1, 'clear above the haze');
  assert.ok(ALIEN_FS.includes('float T = 1.0 - uView.w * (1.0 - max(uT.y, exp(-uT.x / max(0.12, el + 0.04))));'), 'the card\'s is veilT');
  assert.ok(ALIEN_FS.includes(`${1 / VEIL_FAR_M}`));
  assert.equal(airShare(0, 50), 1);
  assert.equal(airShare(60, 50), 0);
  for (const b of OTHERS) assert.equal(alienAirOf(b), null, b.name);
  const s = { depth: 60, k: 0.9, c: [172, 112, 54], up: [0, 0, 1], L: [0, 0, 1], W: 320, H: 180, FOCAL: 220, f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  assert.ok(alienAirPlan(0, { body: N, alt: 0.05, ...s }) && alienAirPlan(1, { body: N, alt: 0.05, ...s }));
  assert.equal(alienAirPlan(0, { body: N, alt: 100, ...s }), null);
  assert.equal(alienAirPlan(0, { body: sc.byId.pw, alt: 0.05, ...s }), null);
});
