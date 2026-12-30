// The giant air's re-tune (docs/giant-scale/retune/, src/flight/giant-scale.js): the light under the decks by the clouds' optical depth, the rings' shadow softened and filled,
// the over pass's edge-aware upsample between the rays, the haze's soft roll-off, and that the card's shaders and frame block carry the same numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudBands, MAVIS_WEATHER, DARK_KM } from '../src/flight/atmosphere.js';
import { airTables } from '../src/flight/haze.js';
import {
  AP, UNDER, RING_FILL, EDGE, cloudTransmit, deckTauAbove, hazeShare, ringFill, ringLightAt, ringShadowAt, shadowK, edgeWeights, softKnee, apCoeffs, bandTop, bandBase,
} from '../src/flight/giant-scale.js';
import { RING } from '../src/render/scatter.js';
import { UI, FRAME_FLOATS, packFrame, flashSources, BOLT_GLOW, MAX_FLASH } from '../src/flight/gpu-air.js';
import { APRAY_FS, OVER_FS, MARCH_FS } from '../src/flight/gpu-air-glsl.js';

const MAVIS_G = 20.98, MAVIS_R = 144628;
const W = MAVIS_WEATHER, B = cloudBands(W, MAVIS_G), T = airTables(W, MAVIS_G);
// (the main deck's full column at the cover the card takes, and the rest's column at a height: haze.js's tables, as the shader reads them)
const colFull = T.colD[UNDER.deckCov * T.dn];
const colRest = (h) => { const f = Math.max(0, Math.min(T.n - 1.001, (h - T.h0) / 0.2)), i = Math.floor(f); return T.col[i] + (T.col[i + 1] - T.col[i]) * (f - i); };
const lightAt = (h, mu = 0.7) => cloudTransmit(deckTauAbove(h, B, colFull, colRest(h)), mu);

test('a cloud\'s transmission: all of it through none, the beam then the diffuse light, falling as 1 / tau for a thick deck, never under its beam', () => {
  const z = cloudTransmit(0, 0.7);
  assert.equal(z.total, 1); assert.equal(z.direct, 1); assert.equal(z.diffuse, 0);
  let last = 2;
  for (const tau of [0, 0.1, 0.5, 1, 2, 5, 10, 20, 50, 100, 300]) {
    for (const mu of [0.1, 0.4, 1]) {
      const c = cloudTransmit(tau, mu);
      assert.ok(c.total >= c.direct - 1e-12 && c.diffuse >= -1e-12, `tau ${tau} mu ${mu}: the beam is part of the total`);
      assert.ok(c.total <= 1 + 1e-12);
    }
    const c = cloudTransmit(tau, 0.7);
    assert.ok(c.total <= last + 1e-12, `less through a thicker cloud (tau ${tau})`);
    last = c.total;
  }
  // (a thick conservative deck: the two-stream asymptote 1 / (1 + 0.75 (1 - g) tau), here dimmed by what the particles take)
  const kAbs = Math.sqrt(3 * (1 - UNDER.albedo) * (1 - UNDER.g * UNDER.albedo));
  assert.ok(Math.abs(cloudTransmit(10, 0.7).total - Math.exp(-kAbs * 10) / (1 + 0.75 * (1 - UNDER.g) * 10)) < 1e-9);
  assert.ok(cloudTransmit(300, 0.7).total < 0.01, 'deep under a thick column it is dark');
});

test('the light floor against optical depth: over the tops the star\'s, between the decks what the main deck lets through (more than the old quarter), falling deeper, dark at the floor', () => {
  const tauDeck = UNDER.tauK * colFull;
  assert.ok(tauDeck > 4 && tauDeck < 20, `the main deck's optical depth ${tauDeck.toFixed(1)} (Jupiter's ammonia cloud: a few to ~10)`);
  const top = bandTop(B.deck, B.k), base = bandBase(B.deck, B.k), lowTop = bandTop(B.low, B.k, 1.8), lowBase = bandBase(B.low, B.k, 1.8);
  assert.ok(lightAt(top + 5).total > 0.95, `over the tops: ${lightAt(top + 5).total.toFixed(3)}`);
  const gap = lightAt(0.5 * (base + lowTop));
  assert.ok(gap.direct < 0.01, 'no beam between the decks');
  assert.ok(gap.total > 0.25 && gap.total < 0.5, `between the decks ${gap.total.toFixed(3)} of the star's light (the stand-in was 0.25; Galileo's probe saw ~40% at 1-2 bar)`);
  const under = lightAt(lowBase - 5);
  assert.ok(under.total < gap.total, `under the lower deck less (${under.total.toFixed(3)})`);
  // (down through the decks the light never comes back up)
  let last = 2;
  for (let h = top + 20; h > -200; h -= 1) { const t = lightAt(h).total; assert.ok(t <= last + 1e-9, `at ${h} km`); last = t; }
  // (the shader's dark toward the floor: haze.js T.ramp, 1 + h / DARK_KM)
  assert.ok(APRAY_FS.includes('max(0.0, 1.0 + h / U_RT.z)'));
  assert.ok(Math.max(0, 1 - DARK_KM / DARK_KM) === 0, 'none at the dark floor');
  // (and none past the terminator: the star's share is by sunLv, as the march's)
  assert.ok(APRAY_FS.includes('U_AP1.w * sunLv * (ph * cl.x * rl.x + cl.y * rl.y) * dark'));
});

test('the photochemical haze lives over the tops: none under the main deck\'s base, all over its middle', () => {
  const base = bandBase(B.deck, B.k);
  assert.equal(hazeShare(base - 1, B), 0);
  assert.equal(hazeShare(B.deck.mid + 1, B), 1);
  const C = apCoeffs(B, W, MAVIS_G);
  for (let i = 0; i < 3; i++) assert.ok(C.haze[i] > 0 && C.haze[i] < C.ext[i], 'the haze\'s own extinction, a part of the whole');
});

test('the rings\' shadow filled: the ring\'s own diffuse light through, the edge softened by the star\'s disc and the cloud\'s and the sky\'s reach, never brighter than unshadowed', () => {
  for (const tau of [0, 0.05, 0.3, 1, 2, 5]) {
    const f = ringFill(tau, 0.144);
    assert.ok(f >= 0 && f <= RING_FILL.ringFwd, `tau ${tau}: ${f}`);
  }
  assert.equal(ringFill(0, 0.144), 0);
  // a ring from 1.2 to 2.2 radii, dense from 1.5 to 1.9 and thin elsewhere; the star 8.3 deg over the plane (Mavis's)
  const R = MAVIS_R, inner = 1.2 * R, outer = 2.2 * R, tauOf = (r) => (r > 1.5 * R && r < 1.9 * R ? 2 : 0.1), ring = { inner, outer, tau: tauOf };
  const e = 8.3 * Math.PI / 180, Lb = [Math.cos(e), 0, Math.sin(e)], mu = Math.sin(e);
  // points on the giant's tops south of the equator, along the meridian toward the star
  const at = (latDeg) => { const l = latDeg * Math.PI / 180, r = R + 7; return [r * Math.cos(l), 0, r * Math.sin(l)]; };
  let seenDense = false, seenEdge = false;
  for (let lat = -1; lat > -25; lat -= 0.002) {
    const p = at(lat), hard = ringShadowAt(p, Lb, ring).through, L = ringLightAt(p, Lb, ring);
    assert.ok(L.direct >= 0 && L.direct <= 1 + 1e-12 && L.diffuse >= L.direct * 0.5 - 1e-9 && L.diffuse <= 1 + 1e-12, `lat ${lat}: ${JSON.stringify(L)}`);
    if (L.rr == null || L.rr < inner || L.rr > outer) continue;
    // (deep in the dense band: as dark as the hard shadow, the diffuse light filled by the ring's own)
    if (L.rr > 1.6 * R && L.rr < 1.8 * R) {
      seenDense = true;
      assert.ok(Math.abs(L.direct - hard) < 1e-6, 'deep inside: the beam as the hard shadow');
      assert.ok(L.diffuse >= hard + (1 - hard) * ringFill(2, mu) - 1e-9, 'the diffuse light at least the ring\'s own');
      assert.ok(L.diffuse < 0.3, `and still dark: ${L.diffuse.toFixed(3)} (Saturn's B ring shadow is a dark band)`);
    }
    // (just inside the dense band's edge: softened, between the thin ring's light and the dense ring's)
    if (Math.abs(L.rr - 1.5 * R) < 0.4 * L.grad * RING_FILL.diffKm) {
      seenEdge = true;
      const thin = 1 - shadowK(0.1, mu), dense = 1 - shadowK(2, mu);
      assert.ok(L.direct > dense + 0.02 && L.direct < thin - 0.02, `at the edge the beam is between: ${L.direct.toFixed(3)} of ${dense.toFixed(3)}..${thin.toFixed(3)}`);
    }
    assert.ok(L.grad > 2 && L.grad < 30, `the crossing radius moves ${L.grad.toFixed(1)} km a km sideways (~1 / sin 8.3 deg)`);
  }
  assert.ok(seenDense && seenEdge, 'the walk crossed the dense band and its edge');
  // (the star on the same side as the point: no shadow)
  const north = [R * Math.cos(0.3), 0, R * Math.sin(0.3)], Ln = ringLightAt(north, Lb, ring);
  assert.equal(Ln.direct, 1); assert.equal(Ln.diffuse, 1);
});

test('the upsample\'s edge weights: they sum to one, flat or textured air is read bilinearly, an edge is followed, smooth ramps are kept', () => {
  const bil = (fx, fy) => { const w = new Array(16).fill(0); w[5] = (1 - fx) * (1 - fy); w[6] = fx * (1 - fy); w[9] = (1 - fx) * fy; w[10] = fx * fy; return w; };
  const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let k = 0; k < 200; k++) {
    const G = Array.from({ length: 16 }, () => rnd() * 255), fx = rnd(), fy = rnd(), { w, A } = edgeWeights(G, fx, fy);
    assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-9 && w.every((x) => x >= 0) && A >= 0 && A <= 1);
  }
  // flat: exactly bilinear
  const flat = edgeWeights(new Array(16).fill(90), 0.3, 0.7);
  assert.equal(flat.A, 0); flat.w.forEach((x, q) => assert.ok(Math.abs(x - bil(0.3, 0.7)[q]) < 1e-12));
  // under the threshold (e0 levels of contrast): bilinear
  const faint = edgeWeights(Array.from({ length: 16 }, (_, q) => 90 + (q % 4 > 1 ? EDGE.e0 * 0.4 : 0)), 0.5, 0.5);
  assert.ok(faint.A < 0.02);
  // a checkerboard (no direction): close to bilinear
  const check = edgeWeights(Array.from({ length: 16 }, (_, q) => (((q % 4) + (q >> 2)) & 1 ? 200 : 40)), 0.4, 0.6);
  assert.ok(check.A < 0.1, `no direction in a checkerboard (A ${check.A.toFixed(3)})`);
  // straight edges at many angles, sampled a ray apart as the march does: read at 3 px a ray against the ideal edge (each pixel's covered share), bilinear against followed
  const P = 3, errOf = (ang, steer) => {
    const nx = Math.cos(ang), ny = Math.sin(ang), c0 = 12.3, val = (x, y) => ((x - c0) * nx + (y - c0) * ny > 0 ? 255 : 0);
    const cov = (x, y) => { let s = 0; for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) s += val(x + (a + 0.5) / 6 / P - 0.5 / P, y + (b + 0.5) / 6 / P - 0.5 / P); return s / 36; };
    let e = 0, n = 0;
    for (let py = 4 * P; py < 20 * P; py++) for (let px = 4 * P; px < 20 * P; px++) {
      const gx = (px + 0.5) / P - 0.5, gy = (py + 0.5) / P - 0.5, i0 = Math.floor(gx), j0 = Math.floor(gy), fx = gx - i0, fy = gy - j0, G = [];
      for (let j = -1; j < 3; j++) for (let i = -1; i < 3; i++) G.push(val(i0 + i, j0 + j));
      const w = steer ? edgeWeights(G, fx, fy).w : bil(fx, fy), v = w.reduce((s, x, q) => s + x * G[q], 0), t = cov(gx, gy);
      if ((t > 0 && t < 255) || Math.abs(v - t) > 1) { e += (v - t) ** 2; n++; }
    }
    return Math.sqrt(e / n);
  };
  let eb = 0, es = 0;
  const angs = [5, 12, 18, 27, 33, 40, 45, 52, 63, 71, 80, 87, 100, 125, 150, 170];
  for (const d of angs) { const a = (d * Math.PI) / 180, b = errOf(a, false), s = errOf(a, true); eb += b; es += s; assert.ok(s < b, `at ${d} deg: followed ${s.toFixed(1)} against bilinear ${b.toFixed(1)}`); }
  assert.ok(es < 0.7 * eb, `the stairs: ${(es / angs.length).toFixed(1)} levels rms against ${(eb / angs.length).toFixed(1)} bilinear`);
  // a pixel well on the bright side of an edge leans on the bright rays
  const G = []; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) G.push(i + 0.4 * j > 1.9 ? 255 : 0);
  const r = edgeWeights(G, 0.95, 0.2), bright = r.w.reduce((s, x, q) => s + (G[q] > 0 ? x : 0), 0);
  assert.ok(r.A > 0.8 && bright > 0.75, `followed (A ${r.A.toFixed(2)}), ${(bright * 100).toFixed(0)}% on the bright side`);
  // a line one ray wide keeps its weight (within 10% of the bilinear read's, over many angles and places)
  let lb = 0, ls = 0;
  for (let a = 0; a < 180; a += 13) {
    const nx = Math.cos((a * Math.PI) / 180), ny = Math.sin((a * Math.PI) / 180), val = (x, y) => (Math.abs((x - 5.2) * nx + (y - 5.2) * ny) < 0.5 ? 255 : 0);
    for (let k = 0; k < 120; k++) {
      const gx = 3 + rnd() * 4, gy = 3 + rnd() * 4, i0 = Math.floor(gx), j0 = Math.floor(gy), fx = gx - i0, fy = gy - j0, G3 = [];
      for (let j = -1; j < 3; j++) for (let i = -1; i < 3; i++) G3.push(val(i0 + i, j0 + j));
      ls += edgeWeights(G3, fx, fy).w.reduce((s, x, q) => s + x * G3[q], 0); lb += bil(fx, fy).reduce((s, x, q) => s + x * G3[q], 0);
    }
  }
  assert.ok(Math.abs(ls / lb - 1) < 0.1, `a thin line's weight: ${(ls / lb).toFixed(3)} of the bilinear's`);
  // a smooth ramp (40 levels a ray) comes through within a level
  for (let a = 0; a < 180; a += 15) {
    const nx = Math.cos((a * Math.PI) / 180), ny = Math.sin((a * Math.PI) / 180), val = (x, y) => 128 + (40 * ((x - 1.5) * nx + (y - 1.5) * ny)) / 3;
    const G2 = []; for (let j = -1; j < 3; j++) for (let i = -1; i < 3; i++) G2.push(val(1 + i, 1 + j));
    for (const [fx, fy] of [[0.2, 0.3], [0.5, 0.5], [0.8, 0.1]]) { const v = edgeWeights(G2, fx, fy).w.reduce((s, x, q) => s + x * G2[q], 0); assert.ok(Math.abs(v - val(1 + fx, 1 + fy)) < 1, `ramp at ${a} deg`); }
  }
});

test('the haze\'s light rolls off toward white, its hue kept, untouched under the knee', () => {
  assert.deepEqual(softKnee([100, 150, AP.knee]), [100, 150, AP.knee]);
  let last = 0;
  for (let m = AP.knee; m < 2000; m += 25) { const c = softKnee([m, m * 0.8, m * 0.5]); assert.ok(c[0] < 255 && c[0] >= last); assert.ok(Math.abs(c[1] / c[0] - 0.8) < 1e-9); last = c[0]; }
});

test('the card carries the same numbers: the frame block\'s new rows, the shaders\' constants', () => {
  for (const k of ['AP3', 'AP4']) assert.ok(UI[k] >= 0 && UI[k] < UI.N);
  assert.equal(FRAME_FLOATS, UI.N * 4);
  const S = { tab: T, iLow: 1, iMid: 1, cLow: 1, cMid: 1, foot: 1, rollA: 0, rollK: 0, flash: 0, age: 0, ageB: 0, wNow: 1, tw: 0, boil: 0, oA0: 0, oA1: 0, oA2: 0, oB0: 0, oB1: 0, oB2: 0, eR: 0, eG: 0, eB: 0, gcR: 0, gcG: 0, gcB: 0, ambR: 0, ambG: 0, ambB: 0 };
  const A = { S, nbx: 1, nby: 1, step: 4, grid: { gx: 1, gy: 1, G: 4 } };
  const F = { B, W, g: MAVIS_G, R: MAVIS_R, dist: MAVIS_R + 20, OB: [MAVIS_R + 20, 0, 0], Lb: [1, 0, 0], hk: 0, tr: [1, 1, 1], hR: 0, hG: 0, hB: 0, gasR: 0, gasG: 0, gasB: 0, T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1], O: [MAVIS_R + 20, 0, 0], fx2: true };
  const view = { w: 320, h: 180, focal: 200, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } }, at = (out, k) => [...out.slice(UI[k] * 4, UI[k] * 4 + 4)];
  const on = packFrame(A, F, view, 0), C = apCoeffs(B, W, MAVIS_G);
  at(on, 'AP3').slice(0, 3).forEach((x, i) => assert.ok(Math.abs(x - C.haze[i]) < 1e-6));
  assert.ok(Math.abs(at(on, 'AP3')[3] - colFull) < 1e-3, 'the main deck\'s full column');
  assert.deepEqual(at(on, 'AP4').map((x) => +x.toFixed(6)), [RING_FILL.diffKm * B.k, RING_FILL.skyKm * B.k, RING_FILL.starRad, 1].map((x) => +x.toFixed(6)));
  assert.equal(at(packFrame(A, { ...F, edgeOff: true }, view, 0), 'AP4')[3], 0, 'post.giantEdge false: the bilinear upsample');
  assert.deepEqual(at(packFrame(A, { ...F, scaleOff: true }, view, 0), 'AP4'), [0, 0, 0, 0], 'the true scale off: none of it');
  // the shaders
  assert.match(APRAY_FS, new RegExp(`#define AP_F ${AP.farSteps}\\b`));
  assert.ok(APRAY_FS.includes('layout(location = 2) out vec4 oC;'), 'the march light\'s transmittance, a third target');
  assert.ok(OVER_FS.includes('uniform sampler2D uApC;') && OVER_FS.includes('edgeW(G, f, wb);'));
  assert.ok(OVER_FS.includes(`${0.5 / EDGE.along ** 2}`) && OVER_FS.includes(`${+(0.5 / EDGE.across ** 2).toFixed(5)}`), 'the Gaussians along and across, from EDGE');
  assert.ok(OVER_FS.includes(`${AP.knee}.0`), 'the haze\'s knee');
  assert.ok(MARCH_FS.includes('vec2 rl = ringLight(p); sunL *= rl.x; difL *= rl.y;'), 'the decks lit through the filled shadow');
  assert.ok(MARCH_FS.includes(`${RING_FILL.ringFwd}`));
  assert.ok(!OVER_FS.includes('mix(0.25, 1.0'), 'the quarter under the deck is gone');
  assert.ok(RING.MU_MIN > 0);
});

test('lightning in the cloud: a bolt\'s own lights are marked for the lampshade glow (no cap, by day too); the storm cells and flickers keep the modest one', () => {
  const R = 70000, Fm = { R, B: { k: 1, deck: { mid: -5 } }, OB: [R + 10, 0, 0], t: 12, storms: () => [[1, 0, 0, 0.000002, 0.8]], T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1] };
  const bolt = { b3: true, lightsB: [{ p: [R - 8, 3, 0], range: 6, k: 0.9 }, { p: [R + 7, 3, 0], range: 30, k: 0.4 }] };
  const { data, n } = flashSources(Fm, [bolt], null, 0.8);
  assert.ok(n >= 2 && n <= MAX_FLASH);
  // (the flash you see first, flagged; the rest not)
  assert.equal(data[5], 1); assert.equal(data[13], 1);
  for (let i = 2; i < n; i++) assert.equal(data[i * 8 + 5], 1, 'a cell or a flicker'); // (2026-12-30: the owner made the cells and flickers real hidden flashes, lit through the bolt glow (lightning3d.js cloudGlows), so they carry the flag too)
  assert.ok(MARCH_FS.includes('if (b.y > 0.5)') && MARCH_FS.includes('min(g2.x, 0.5) * (1.0 - 0.65 * clamp01(rSunK))'), 'the cap and the day\'s dimming for the cells and flickers only');
  assert.ok(MARCH_FS.includes(`gb / (1.0 + gb / ${BOLT_GLOW.cap}.0)`) && MARCH_FS.includes(`${BOLT_GLOW.lengthKm}.0 * U_HZT.z`), 'the bolts\' rolled off and diffused through the deck');
  assert.ok(!/min\(glowAt\(p\), 0\.5\)/.test(MARCH_FS));
  // (1 / r out of the core, fading over a deck's depth: at three reaches of a 6 km light still ~9% of the core's, where the old Gaussian left e^-9)
  const r = 3, glow = (1 / Math.sqrt(r * r + 1)) * Math.exp(-(r * 6) / Math.max(BOLT_GLOW.lengthKm, 6));
  assert.ok(glow > 0.05 && Math.exp(-9) < 0.001);
});
