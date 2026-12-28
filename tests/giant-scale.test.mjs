// A gas giant's air at its true scale (docs/giant-scale/, src/flight/giant-scale.js): the decks by pressure, the haze's extinction against distance, the rings' arch seen from
// inside and their shadow on the air, and that the card's shaders read the same numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cloudBands, weatherOf, LAYOUTS, DECKS_V, MAVIS_WEATHER, layersAt, deepSigma } from '../src/flight/atmosphere.js';
import { LOOKS } from '../src/render/looks.js';
import {
  AP, apCoeffs, tauUp, columnAlong, apTransmit, horizonKm, grazingColumn, ringElevation, ringShadowAt, shadowK, ringShadowTable, ringTauFrom, deckPressures, barAt, heightOfBar,
} from '../src/flight/giant-scale.js';
import { ringProfile, ringletK } from '../src/render/celestial.js';
import { ringDustAt } from '../src/render/ringlight.js';
import { ringTau, RING } from '../src/render/scatter.js';
import { UI, FRAME_FLOATS, packTablesRing, packTables } from '../src/flight/gpu-air.js';
import { airTables } from '../src/flight/haze.js';
import { MARCH_FS, APRAY_FS } from '../src/flight/gpu-air-glsl.js';
import { RING_FS } from '../src/flight/gpu-rings-glsl.js';

const D2R = Math.PI / 180;
const MAVIS_G = 20.98, MAVIS_R = 144628;
const W = MAVIS_WEATHER, B = cloudBands(W, MAVIS_G);
// (the other giants' weathers: Jupiter's and Saturn's looks, an ice giant's (methane), as the air reads them)
const GIANTS = [
  { name: 'Mavis 1102', W, g: MAVIS_G },
  { name: 'Jupiter', W: LOOKS.jupiter.weather, g: 24.8 },
  { name: 'Saturn', W: LOOKS.saturn.weather, g: 10.4 },
  { name: 'an ice giant', W: { ...LOOKS.saturn.weather, id: 'ice-test', referenceTempK: 70, haze: [128, 196, 220], hazeK: 2.2, methane: 1 }, g: 4.98 },
];

test('the decks by pressure (layout 2): ammonia tops near 0.7 bar, NH4SH near 2-3 bar, water at 5-7 bar, tens of km apart with clear air between', () => {
  assert.equal(DECKS_V, 2);
  for (const G of GIANTS) {
    const Bg = cloudBands(G.W, G.g), { decks, gaps } = deckPressures(Bg, G.W, G.g);
    const [nh3, nh4sh, water] = decks;
    assert.ok(nh3.barTop > 0.6 && nh3.barTop < 0.9, `${G.name}: the ammonia deck's tops at ${nh3.barTop.toFixed(2)} bar`);
    assert.ok(nh4sh.bar > 2 && nh4sh.bar < 3.2, `${G.name}: the NH4SH deck at ${nh4sh.bar.toFixed(2)} bar`);
    assert.ok(water && water.bar > 5 && water.bar < 7, `${G.name}: the water deck at ${water && water.bar.toFixed(2)} bar`);
    // (each giant's heights by its own scale height: the same pressures, its km by k)
    for (let i = 1; i < decks.length; i++) {
      const apart = (decks[i - 1].mid - decks[i].mid) / Bg.k;
      assert.ok(apart > 20 && apart < 50, `${G.name}: ${decks[i - 1].name} to ${decks[i].name} ${apart.toFixed(1)} km apart (Mavis km)`);
    }
    for (const gp of gaps) assert.ok(gp / Bg.k > 10, `${G.name}: a clear gap of ${(gp / Bg.k).toFixed(1)} km (Mavis km) between decks`);
  }
  // (layout 1, kept to compare: the decks stacked as Earth's are, the main deck's base all but on the lower deck's top)
  const old = deckPressures(cloudBands(W, MAVIS_G, 1), W, MAVIS_G);
  assert.ok(old.gaps[0] < 3 && old.decks.length === 2, `layout 1's gap ${old.gaps[0].toFixed(1)} km, no water deck`);
  // (the main deck, which every height in the game hangs off, has not moved: its middle and top as before; Sagan Spire at 18 km floats over its tops, near 0.5 bar)
  assert.deepEqual([LAYOUTS[1].deck[0], LAYOUTS[1].deck[1]], [LAYOUTS[2].deck[0], LAYOUTS[2].deck[1]]);
  assert.ok(18 > deckPressures(B, W, MAVIS_G).decks[0].top + 8 && Math.abs(barAt(W, MAVIS_G, 18) - 0.5) < 0.08, `Sagan Spire's 18 km: ${barAt(W, MAVIS_G, 18).toFixed(2)} bar, over the tops`);
  assert.ok(Math.abs(heightOfBar(W, MAVIS_G, 2) - -21.7) < 1, `2 bar at ${heightOfBar(W, MAVIS_G, 2).toFixed(1)} km (the adiabat under 1 bar)`);
});

test('between the decks: thin haze, not cloud; the water deck a deck in the murk\'s row', () => {
  const sig = (h) => { const L = layersAt(B, h); return B.deck.sigma * L.deck + B.low.sigma * L.low + B.haze.sigma * L.haze + B.trough.sigma * L.trough + (B.water ? B.water.sigma * L.water : 0) + deepSigma(B.deep, h); };
  const gapMid = (B.deck.mid - 2.7 - 1.22 * B.deck.down + B.low.mid + 1.8 + 1.22 * B.low.up) / 2;
  assert.ok(sig(gapMid) < 0.08 && sig(gapMid) > 0.005, `the gap's haze ${sig(gapMid).toFixed(3)} a km: you see tens of km across it`);
  assert.ok(sig(B.water.mid) > 1, `in the water deck ${sig(B.water.mid).toFixed(2)} a km`);
  const T = airTables(W, MAVIS_G), i = Math.round((B.water.mid - T.h0) / 0.2);
  assert.ok(T.deep[i] > 1.5, `the murk's row holds the water deck (${T.deep[i].toFixed(2)})`);
});

test('haze extinction against distance: from the cloud tops you see a few hundred km, the horizon washes out flat, blue goes first', () => {
  const C = apCoeffs(B, W, MAVIS_G);
  assert.ok(Math.abs(C.H - 28.4) < 0.5, `Mavis's scale height ${C.H.toFixed(1)} km`);
  assert.ok(C.ext[2] > C.ext[1] && C.ext[1] > C.ext[0], 'blue taken out first (Rayleigh in H2/He under a haze)');
  const O = [MAVIS_R + 15, 0, 0], d = [0, 1, 0]; // (level, 15 km up)
  let last = 1, d1 = null;
  for (const D of [10, 25, 50, 100, 150, 200, 300, 400]) {
    const Tg = apTransmit(C, columnAlong(O, d, 0, D, MAVIS_R, C.H, 400))[1];
    assert.ok(Tg < last, `less gets through the farther: ${D} km ${Tg.toFixed(3)}`);
    if (d1 == null && Tg < Math.exp(-1)) d1 = D;
    last = Tg;
  }
  assert.ok(d1 >= 50 && d1 <= 300, `an optical depth of 1 between 50 and 300 km at 15 km up (${d1} km)`);
  // (a grazing way to the horizon: thousands of km of air, the haze's own light and nothing of what is beyond)
  const hz = horizonKm(MAVIS_R, 15), col = grazingColumn(MAVIS_R, 15, C.H);
  assert.ok(hz > 1500 && C.ext[1] * col > 10, `the horizon ${hz.toFixed(0)} km off, ${(C.ext[1] * col).toFixed(0)} optical depths along it`);
  const T = apTransmit(C, columnAlong(O, d, 0, 300, MAVIS_R, C.H, 400));
  assert.ok(T[0] > T[1] && T[1] > T[2], `what is far is reddened: ${T.map((x) => x.toFixed(3))}`);
  // (straight up from the cloud tops: an optical depth of a few tenths to one, the sky the haze's light)
  const up = tauUp(C, B.deck.mid + B.deck.up);
  assert.ok(up[1] > 0.3 && up[1] < 1.5, `straight up from the tops: ${up[1].toFixed(2)}`);
});

test('the shader\'s integral (AP.steps, closer near the eye) holds to the true column along level, slant and grazing ways', () => {
  const C = apCoeffs(B, W, MAVIS_G);
  const O = [MAVIS_R + 14, 0, 0];
  for (const [e, D] of [[0, 150], [0, 400], [-0.03, 600], [0.15, 300], [0.5, 200]]) {
    const d = [Math.sin(e), Math.cos(e), 0], fine = columnAlong(O, d, 0, D, MAVIS_R, C.H, 4000, B.low.mid), coarse = columnAlong(O, d, 0, D, MAVIS_R, C.H, AP.steps, B.low.mid);
    const tf = Math.exp(-C.ext[1] * fine), tc = Math.exp(-C.ext[1] * coarse);
    assert.ok(Math.abs(tf - tc) < 0.06, `elevation ${e}, ${D} km: ${tc.toFixed(3)} against ${tf.toFixed(3)}`);
  }
});

test('the aerial perspective by giant: each its own scale height, an ice giant\'s haze bluer and its red taken by methane', () => {
  const Cs = GIANTS.map((G) => apCoeffs(cloudBands(G.W, G.g), G.W, G.g));
  for (const C of Cs) assert.ok(C.ext.every((x) => x > 0 && x < 0.2) && C.rayShare > 0 && C.rayShare < 1);
  const mav = Cs[0], ice = Cs[3];
  assert.ok(ice.H > 1.5 * mav.H, `the ice giant's air twice as tall (${ice.H.toFixed(0)} km)`);
  const alb = (C) => C.sca.map((s, i) => s / C.ext[i]);
  assert.ok(alb(ice)[2] / alb(ice)[0] > alb(mav)[2] / alb(mav)[0], 'what an ice giant\'s air scatters is bluer than what Mavis\'s does');
});

test('the rings\' arch from inside: by latitude and height, every radius a curve rising out of the horizon on the equator\'s side', () => {
  const R = MAVIS_R, e = (lat, rr, az = 0, alt = 14) => ringElevation(lat * D2R, alt, R, rr * R, az);
  // on the meridian: the plane's point of that radius straight toward the equator, its elevation from the eye's place (any height) by the direct geometry
  for (const [lat, alt] of [[15, 14], [25, 14], [35, 14], [25, 300], [40, 600]]) {
    for (const rr of [1.3, 2.0, 2.6]) {
      const got = e(lat, rr, 0, alt), r0 = R + alt, E = [r0 * Math.cos(lat * D2R), r0 * Math.sin(lat * D2R)], P = [rr * R, 0], v = [P[0] - E[0], P[1] - E[1]], up = [Math.cos(lat * D2R), Math.sin(lat * D2R)];
      const want = Math.asin((v[0] * up[0] + v[1] * up[1]) / Math.hypot(...v));
      if (got != null) assert.ok(Math.abs(got - want) < 1e-3, `lat ${lat}, ${alt} km, ${rr} R: ${got / D2R} against ${want / D2R}`);
    }
  }
  const in25 = e(25, 1.3), out25 = e(25, 2.6);
  assert.ok(out25 > in25 && in25 > 0, `the outer edge higher than the inner (${(in25 / D2R).toFixed(1)} to ${(out25 / D2R).toFixed(1)} deg from 25 deg)`);
  assert.ok(e(25, 1.3, 0.6) < in25, 'an arch: lower away from the meridian');
  assert.ok(e(35, 1.3) < in25 && e(15, 1.3) > in25, 'nearer the equator, higher in the sky');
  assert.equal(e(55, 1.3), null, 'far north the inner rings are under the horizon (behind the giant)');
});

// Saturn's real rings as sol.js ringFrom builds them (bands and gaps in radii), for the C, B and A rings and the Cassini Division
const sol = JSON.parse(fs.readFileSync(new URL('../data/sol.json', import.meta.url))), SR = 58232, rs = sol.rings.saturn;
const SAT = (() => {
  const bands = rs.bands.map((x) => ({ name: x.name, inner: x.innerKm / SR, outer: x.outerKm / SR, k: x.density, tau: x.tau, rock: x.dust ? 0 : x.density, tint: x.tint, ...(x.dust ? { dust: true } : {}), ...(x.dustFrac != null ? { dustFrac: x.dustFrac } : {}) }));
  const gaps = (rs.gaps || []).map((g) => ({ name: g.name, inner: g.innerKm / SR, outer: g.outerKm / SR }));
  const sheet = rs.sheetKm || Math.max(...rs.bands.map((x) => x.outerKm));
  return { inner: Math.min(...rs.bands.map((x) => x.innerKm)) / SR, outer: sheet / SR, bands, gaps, tint: [200, 190, 170] };
})();

test('the rings\' shadow table: the ring pass\'s profile (bands, gaps, ringlets, dust) as an optical depth by radius', () => {
  const MG = { inner: 1.3, outer: 2.698, ringlets: 2023, tint: [198, 190, 206] }; // (Mavis 1102's: authored.js, no bands: the generated profile)
  for (const G of [MG, SAT]) {
    const n = 1800, t = ringShadowTable(G, n), pp = (G.outer - G.inner) / n;
    for (let i = 5; i < n; i += 97) {
      const x = G.inner + ((i + 0.5) / n) * (G.outer - G.inner), k = ringProfile(G, x, pp) * ringletK(G, x, pp), want = k > 0 ? ringTau(k) * (1 - ringDustAt(G, x, k)) : 0;
      assert.ok(Math.abs(ringTauFrom(t, G, x) - want) < 1e-5, `x ${x.toFixed(3)}: ${ringTauFrom(t, G, x)} against ${want}`);
    }
  }
  // Saturn's: the B ring the darkest shadow, the Cassini Division and the C ring far lighter, nothing in the Huygens Gap
  const t = ringShadowTable(SAT, 4000), at = (name) => { const b = SAT.bands.find((x) => x.name === name); return ringTauFrom(t, SAT, (b.inner + b.outer) / 2); };
  assert.ok(at('B ring') > at('A ring') && at('A ring') > at('C ring') && at('A ring') > at('Cassini Division'), `B ${at('B ring').toFixed(2)}, A ${at('A ring').toFixed(2)}, C ${at('C ring').toFixed(2)}, Cassini ${at('Cassini Division').toFixed(2)}`);
  const hg = SAT.gaps.find((g) => g.name === 'Huygens Gap');
  assert.ok(ringTauFrom(t, SAT, (hg.inner + hg.outer) / 2) < 0.6 * at('B ring'), 'the Huygens Gap lets the light through');
});

test('the rings\' shadow on the air: where the star\'s way crosses the plane, on the hemisphere away from the star, by the ring\'s opacity there', () => {
  const R = MAVIS_R, G = SAT, t = ringShadowTable(G, 4000), ring = { inner: G.inner * R, outer: G.outer * R, tau: (rr) => ringTauFrom(t, G, rr / R) };
  const sinA = 0.144, Lb = [Math.sqrt(1 - sinA * sinA), 0, sinA]; // (the star 8.3 deg over the plane, as Mavis's is: its shadow in the south)
  const at = (latDeg, lonDeg = 0, alt = 14) => { const la = latDeg * D2R, lo = lonDeg * D2R, r = R + alt; return [r * Math.cos(la) * Math.cos(lo), r * Math.cos(la) * Math.sin(lo), r * Math.sin(la)]; };
  // (the star's side of the plane: no shadow; the other side: the crossing radius grows from the equator toward the pole)
  assert.equal(ringShadowAt(at(10), Lb, ring).through, 1);
  assert.equal(ringShadowAt(at(10), Lb, ring).rr, null);
  let lastR = 0;
  for (const la of [-1, -3, -6, -9, -12]) { const q = ringShadowAt(at(la), Lb, ring); assert.ok(q.rr > lastR, `south ${la}: crossing ${q.rr && (q.rr / R).toFixed(2)} R`); lastR = q.rr; }
  // the crossing where geometry puts it: s = -z / Lz along the star's way
  const p = at(-6), q = ringShadowAt(p, Lb, ring), s = -p[2] / Lb[2], want = Math.hypot(p[0] + Lb[0] * s, p[1] + Lb[1] * s);
  assert.ok(Math.abs(q.rr - want) < 1e-6);
  // under the B ring the light is mostly stopped, as scatter.js ringShadowK has it
  const bB = G.bands.find((x) => x.name === 'B ring');
  let la = 0;
  for (let l = 0; l > -30; l -= 0.01) { const r = ringShadowAt(at(l), Lb, ring).rr; if (r && r / R > (bB.inner + bB.outer) / 2) { la = l; break; } }
  const under = ringShadowAt(at(la), Lb, ring);
  assert.ok(under.through < 0.3, `under the B ring ${under.through.toFixed(2)} gets through`);
  assert.ok(Math.abs(under.through - (1 - shadowK(ring.tau(under.rr), sinA))) < 1e-9);
  assert.ok(Math.abs(RING.SHADOW_K - 0.85) < 1e-9);
});

test('the card reads the same numbers: the frame block\'s slots, the shadow table\'s row, the shaders\' constants', () => {
  for (const k of ['AP0', 'AP1', 'AP2', 'RNG']) assert.ok(UI[k] >= 0 && UI[k] < UI.N);
  assert.equal(FRAME_FLOATS, UI.N * 4);
  const T = airTables(W, MAVIS_G), P = packTables(T), MG = { inner: 1.3, outer: 2.698, ringlets: 2023, tint: [198, 190, 206] }, R4 = packTablesRing(T, MG, 'test');
  assert.equal(R4.tab4.length, P.n * 16);
  const row = ringShadowTable(MG, P.n);
  for (let i = 0; i < P.n; i += 131) assert.equal(R4.tab4[(3 * P.n + i) * 4], Math.fround(row[i]));
  for (let i = 0; i < P.tab.length; i += 997) assert.equal(R4.tab4[i], P.tab[i]);
  assert.equal(packTablesRing(T, null).tab4[(3 * P.n + 7) * 4], 0, 'no ring: an empty row');
  assert.match(APRAY_FS, new RegExp(`#define AP_N ${AP.steps}\\b`));
  assert.match(MARCH_FS, /float ringSun\(vec3 p\)/);
  assert.match(MARCH_FS, new RegExp(`${RING.SHADOW_K}`));
  assert.match(RING_FS, /kd\.w > 0\.5/, 'the ring pass\'s slant from inside the air');
});
