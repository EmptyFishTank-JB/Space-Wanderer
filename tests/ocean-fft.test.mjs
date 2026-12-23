// The sea's second stage (src/flight/sea-fft.js, and what it changed in sea.js, sea-field.js, sea-draw.js, coast.js,
// render.js): the wind's sea as a JONSWAP spectrum turned into waves by a Fourier transform, with the world's own pull
// and the water's depth; the flight and the picture reading the same sea; the sun's glint a soft column narrowing toward
// the horizon, not a block; the far sea brightening toward the horizon at a low sun; a craft's shadow faint on deep
// water; turquoise only over a shallow floor; the clouds of the trades over the sea and Blackwater's storm where Codex
// put it; the foam as white as Monahan's cover for the wind; and the picture as steady as the first stage's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { systemScene, advance, v3, fromBody, toBody } from '../src/flight/world3d.js';
import { ortho } from '../src/flight/craft.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { makeFFT, makeOcean, sampleWaves, omegaOf, SEA_LOOP, PHYS_K, FOAM_DT } from '../src/flight/sea-fft.js';
import { windSea, whitecapCover, coxMunk, surfaceAt, anchorFor, oceanOf, anchorHs } from '../src/flight/sea.js';
import { SeaField } from '../src/flight/sea-field.js';
import { seaLight, waterBody, fresnel, roughRefl, cloudsOf, cloudAt, SUN_SHARE as _S, DEEP } from '../src/flight/sea-draw.js';
import * as SD from '../src/flight/sea-draw.js';
import { DAMIAN_COAST, BLACKWATER, coastFrame, coastToBody, coastBed } from '../src/flight/coast.js';
import { bodyTexture } from '../src/render/celestial.js';

void _S;
const LOW_SUN = 1058098.55, HIGH_SUN = 2178305.78, G_DAMIAN = 8.7398;
function damian(mt = LOW_SUN) {
  const at = mavisAt(MW1_SEED, data.space), scene = systemScene(MW1_SEED, at.systemId, data.space, mt);
  advance(scene, mt);
  return { scene, b: scene.bodies.find((q) => q.b && q.b.authored === 'damian') };
}
/** A camera h m over (x, y) m of the coast's frame, looking along rel rad from the sun's bearing, pitched by pitch. */
function camAt(b, x, y, h, rel = -0.56, pitch = -0.12) {
  const nB = coastToBody(b, x, y), F = coastFrame(b), up = nB;
  const east = v3.norm(v3.sub(F.e, v3.mul(up, v3.dot(F.e, up)))), north = v3.cross(up, east);
  const Lb = toBody(b, v3.norm(v3.mul(b.c, -1)));
  const az = Math.atan2(v3.dot(Lb, north), v3.dot(Lb, east)) + rel, hd = v3.add(v3.mul(east, Math.cos(az)), v3.mul(north, Math.sin(az)));
  const f = v3.norm(v3.add(v3.mul(hd, Math.cos(pitch)), v3.mul(up, Math.sin(pitch))));
  return { p: v3.add(b.c, fromBody(b, v3.mul(nB, b.R + h / 1000))), ...ortho(fromBody(b, f), fromBody(b, up)) };
}
const draw = (r, scene, cam, more = {}) => { r.render(null, { scene, sky: null, cam, t: 40, orbits: false, ...more }, 1); return r.R; };
const lumaOf = (R) => { const L = new Float32Array(R.w * R.h); for (let k = 0; k < L.length; k++) L[k] = 0.299 * R.bytes[k * 4] + 0.587 * R.bytes[k * 4 + 1] + 0.114 * R.bytes[k * 4 + 2]; return L; };
/** The first row (from the top) in column x where the sea pass found the sea (its march's cells), or -1. */
const horizonRow = (r, x) => { const K = r.seaPass.cells.k; for (let y = 0; y < 180; y++) if (K[y * 320 + x]) return y; return -1; };

test('the transform: the FFT is the direct sum (to 1e-9), the inverse transform as the spectrum turns into the sea', () => {
  for (const N of [8, 16]) {
    const f = makeFFT(N), re = new Float64Array(N * N), im = new Float64Array(N * N);
    for (let i = 0; i < N * N; i++) { re[i] = Math.sin(i * 1.3) + 0.2 * Math.cos(i * 0.7); im[i] = Math.cos(i * 0.31) - 0.1 * i / N; }
    const R0 = re.slice(), I0 = im.slice();
    f.fft2(re, im);
    let err = 0, mag = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let sr = 0, si = 0;
      for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) { const a = (2 * Math.PI * (u * x + v * y)) / N, c = Math.cos(a), s = Math.sin(a), o = v * N + u; sr += R0[o] * c - I0[o] * s; si += R0[o] * s + I0[o] * c; }
      err = Math.max(err, Math.abs(sr - re[y * N + x]), Math.abs(si - im[y * N + x])); mag = Math.max(mag, Math.abs(sr));
    }
    assert.ok(err < 1e-9 * Math.max(1, mag), `N ${N}: ${err}`);
  }
});

test("the spectrum: JONSWAP's significant height and peak period for the wind, with Damian's pull and Earth's", () => {
  for (const g of [G_DAMIAN, 9.81]) {
    for (const [U, F] of [[7, 3000], [12, 3000], [20, 3000], [28, 70]]) {
      const ws = { ...windSea(U, F, g), dir: 0.4 }, sea = makeOcean(ws, U, g, 4000, 77);
      const v = sea.cascades.reduce((s, c) => s + c.variance, 0), Hs = 4 * Math.sqrt(v);
      // (Pierson-Moskowitz fully developed, Hs = 0.21 U²/g; fetch-limited, the Shore Protection Manual's)
      const want = F >= 3000 ? (0.21 * U * U) / g : (1.6e-3 * Math.sqrt((g * F * 1000) / (U * U)) * U * U) / g;
      assert.ok(Math.abs(Hs / want - 1) < 0.1, `g ${g}, U ${U}: Hs ${Hs.toFixed(2)} m against ${want.toFixed(2)}`);
      // the drawn waves' own variance, not only the spectrum's: 2 Σ|a|²
      let drawn = 0;
      for (const c of sea.cascades) for (let o = 0; o < c.ar.length; o++) drawn += 2 * (c.ar[o] ** 2 + c.ai[o] ** 2);
      assert.ok(Math.abs(4 * Math.sqrt(drawn) / Hs - 1) < 0.01, 'the grids carry it');
      // the peak period: the most energetic band of periods (0.25 s wide)
      const bins = new Map();
      for (const c of sea.cascades) for (let o = 0; o < c.om.length; o++) if (c.om[o] > 0) { const T = Math.round(((2 * Math.PI) / c.om[o]) * 4) / 4; bins.set(T, (bins.get(T) || 0) + c.ar[o] ** 2 + c.ai[o] ** 2); }
      let Tp = 0, best = 0;
      for (const [T, e] of bins) if (e > best) { best = e; Tp = T; }
      assert.ok(Math.abs(Tp / ws.Tp - 1) < 0.1, `g ${g}, U ${U}: Tp ${Tp} s against ${ws.Tp.toFixed(2)}`);
      if (F >= 3000) assert.ok(Math.abs(ws.Tp / ((2 * Math.PI * U) / (0.877 * g)) - 1) < 0.1, 'ωp = 0.877 g / U');
      // the slopes it resolves, under Cox and Munk's whole (the rest is the roughness a pixel can't show)
      assert.ok(sea.sig2 > 0.004 && sea.sig2 < coxMunk(U), `g ${g}, U ${U}: its slopes' variance ${sea.sig2.toFixed(4)} under Cox-Munk's ${coxMunk(U).toFixed(4)}`);
    }
  }
});

test('the dispersion over depth: every wave number of the grids runs at ω² = g k tanh(k h), the world\'s own g', () => {
  for (const depth of [6, 40, 4000]) {
    const sea = makeOcean({ ...windSea(9, 3000, G_DAMIAN), dir: 1 }, 9, G_DAMIAN, depth, 5);
    let n = 0;
    for (const c of sea.cascades) for (let o = 0; o < c.om.length; o++) {
      if (!(c.om[o] > 0)) continue;
      const k = c.k[o], w = c.om[o];
      assert.ok(Math.abs(w - Math.sqrt(G_DAMIAN * k * Math.tanh(k * depth))) <= Math.PI / SEA_LOOP + 1e-9, `h ${depth}: k ${k}`); // (the frequencies are whole turns of the sea's loop now, for the card's float32 time: within half a turn's step)
      n++;
    }
    assert.ok(n > 10000, `${n} wave numbers`);
  }
  // shallow water slows a long wave: at 6 m a 60 m wave runs at under √(g h) (and well under deep water's speed)
  const k = (2 * Math.PI) / 60, cDeep = omegaOf(k, 4000, G_DAMIAN) / k, cShallow = omegaOf(k, 6, G_DAMIAN) / k;
  assert.ok(cShallow < Math.sqrt(G_DAMIAN * 6) && cShallow < 0.85 * cDeep, `${cShallow.toFixed(2)} m/s against ${cDeep.toFixed(2)}`);
});

test('the one wave function: the flight (the spectrum\'s biggest waves summed at a point) and the picture (its grids) agree', () => {
  const { b } = damian();
  for (const [x, y] of [[-790, -690], [-4000, 9500], [0, -1200]]) {
    const nE = coastToBody(b, x, y), f = new SeaField().build(b, nE, 30, LOW_SUN), L0 = f.levels[0], A = anchorFor(b, nE), Hs = anchorHs(A);
    let e2 = 0, n = 0;
    for (let q = 0; q < 160; q++) {
      const px = L0.x0 + (0.1 + 0.8 * ((q * 0.618) % 1)) * L0.s * (L0.N - 1), py = L0.y0 + (0.1 + 0.8 * ((q * 0.377) % 1)) * L0.s * (L0.N - 1);
      const R = A.Rm, p = [A.n0[0] * R + A.e[0] * px + A.n[0] * py, A.n0[1] * R + A.e[1] * px + A.n[1] * py, A.n0[2] * R + A.e[2] * px + A.n[2] * py];
      const s = surfaceAt(b, v3.norm(p), LOW_SUN);
      e2 += (f.hAt(0, px, py) - s.waterM) ** 2; n++;
    }
    const rms = Math.sqrt(e2 / n);
    assert.ok(rms < 0.1 * Hs, `(${x}, ${y}): rms ${rms.toFixed(3)} m against Hs ${Hs.toFixed(2)} m`);
  }
  // the biggest waves hold nearly all of each grid's height
  const O = oceanOf(anchorFor(b, coastToBody(b, 0, 0)));
  O.cascades.forEach((c, i) => assert.ok(c.topWaves(PHYS_K[i]).held > 0.9, `grid ${i}: ${c.topWaves(PHYS_K[i]).held}`));
});

test('the sea at a moment is that moment\'s alone: a grid\'s surface and foam the same however it got there', () => {
  const sea = makeOcean({ ...windSea(14, 3000, G_DAMIAN), dir: 0.2 }, 14, G_DAMIAN, 4000, 9, whitecapCover(14));
  const t = 123456.75, a = sea.cascades[1];
  for (const dt of [0, 0.7, 2.3]) a.surface(t - dt, sea.foamK); // (other moments first: its foam's kept moments)
  const S1 = a.surface(t, sea.foamK).mips[0].d.slice();
  const fresh = makeOcean({ ...windSea(14, 3000, G_DAMIAN), dir: 0.2 }, 14, G_DAMIAN, 4000, 9, whitecapCover(14)).cascades[1].surface(t, sea.foamK).mips[0].d;
  let diff = 0;
  for (let i = 0; i < S1.length; i++) if (S1[i] !== fresh[i]) diff++;
  assert.equal(diff, 0, 'a fresh grid at that moment: the same heights, slopes and foam to the bit');
  // and the point's sample is the same whatever was asked before
  const T = a.topWaves(PHYS_K[1]), o1 = sampleWaves(T, 31.5, -7.25, t, [0, 0, 0, 0]).slice();
  sampleWaves(T, 1, 2, t + 9, [0, 0, 0, 0]);
  assert.deepEqual(sampleWaves(T, 31.5, -7.25, t, [0, 0, 0, 0]), o1);
});

test('whitecaps from the folds: the foam covers about what Monahan\'s cover for the wind says (within ×2), none in a light breeze', () => {
  const share = (U) => {
    const sea = makeOcean({ ...windSea(U, 3000, G_DAMIAN), dir: 0.3 }, U, G_DAMIAN, 4000, 21, whitecapCover(U));
    if (!sea.foamK) return 0;
    // (as the picture has it: the two grids' foam added at a point, on 4000 points of a 300 m square)
    let n = 0, hit = 0;
    for (const t of [500.1, 512.6, 530.35]) {
      const S = sea.cascades.map((c) => c.surface(t, sea.foamK).mips[0]);
      for (let q = 0; q < 4000; q++) {
        const x = ((q * 0.618034) % 1) * 300, y = ((q * 0.754878) % 1) * 300;
        let f = 0;
        for (const M of S) { const i = Math.floor(x / M.texel) & (M.n - 1), j = Math.floor(y / M.texel) & (M.n - 1); f += M.d[(j * M.n + i) * 5 + 4]; }
        n++; if (f >= 0.5) hit++;
      }
    }
    return hit / n;
  };
  for (const U of [8, 12, 20]) {
    const got = share(U), want = whitecapCover(U);
    assert.ok(got > want / 2 && got < want * 2, `U ${U}: ${(got * 100).toFixed(2)}% white, Monahan ${(want * 100).toFixed(2)}%`);
  }
  assert.ok(share(3.5) < 0.001, 'a light breeze breaks almost nowhere');
  assert.equal(FOAM_DT, 0.5);
});

test('the glint at a low sun: a soft column narrowing toward the horizon under the sun, no block of solid white, no hard sides', () => {
  const { scene, b } = damian(LOW_SUN), r = new SpaceRenderer(), R = draw(r, scene, camAt(b, -790, -690, 19, 0, -0.1)), L = lumaOf(R), W = R.w;
  const hy = horizonRow(r, 160);
  assert.ok(hy > 20 && hy < 120, `the horizon at row ${hy}`);
  // the path's width at half its height over the sea round it, on a row just under the horizon and one well below
  const widthAt = (y) => {
    const row = Array.from({ length: W }, (_, x) => L[y * W + x]), base = row.slice().sort((a, c) => a - c)[Math.floor(W * 0.3)], peak = Math.max(...row);
    const half = base + (peak - base) / 2;
    let x0 = row.indexOf(peak), x1 = x0;
    while (x0 > 0 && row[x0 - 1] > half) x0--;
    while (x1 < W - 1 && row[x1 + 1] > half) x1++;
    return { w: x1 - x0 + 1, peak, base, row };
  };
  const top = widthAt(hy + 4), bottom = widthAt(Math.min(R.h - 6, hy + 70));
  assert.ok(top.w < bottom.w, `narrower toward the horizon: ${top.w} px against ${bottom.w} px below`);
  assert.ok(top.peak - top.base > 40, `a bright path: ${top.base.toFixed(0)} to ${top.peak.toFixed(0)}`);
  // no hard sides: across the path's rows near the horizon (where no wave a pixel shows breaks it) no step between
  // neighboring pixels larger than a few levels
  let maxStep = 0;
  for (let y = hy + 2; y < hy + 12; y++) for (let x = 1; x < W; x++) maxStep = Math.max(maxStep, Math.abs(L[y * W + x] - L[y * W + x - 1]));
  assert.ok(maxStep <= 12, `the path's edges soft: the biggest step between neighbors ${maxStep.toFixed(1)}`);
  // and not a block of solid white
  let white = 0, sea = 0;
  for (let k = (hy + 1) * W; k < L.length; k++) { if (R.depth[k] <= 0) continue; sea++; if (R.bytes[k * 4] >= 254 && R.bytes[k * 4 + 1] >= 254 && R.bytes[k * 4 + 2] >= 254) white++; }
  assert.ok(white / sea < 0.002, `${white} of ${sea} sea pixels solid white`);
});

test('the far sea at a low sun brightens toward the horizon and the horizon\'s sky (Fresnel\'s, the slopes averaged, and the haze)', () => {
  const { scene, b } = damian(LOW_SUN), r = new SpaceRenderer(), R = draw(r, scene, camAt(b, -790, -690, 19, Math.PI, -0.22)), L = lumaOf(R), W = R.w;
  const x = 160, hy = horizonRow(r, x), avg = (y) => { let s = 0; for (let i = x - 40; i < x + 40; i++) s += L[y * W + i]; return s / 80; };
  const sky = avg(hy - 3), last = avg(hy), mid = avg(hy + 6), low = avg(hy + 30);
  assert.ok(last > mid && mid > low, `brighter toward the horizon: ${low.toFixed(0)}, ${mid.toFixed(0)}, ${last.toFixed(0)}`);
  assert.ok(last > 0.55 * sky, `the last of the sea ${last.toFixed(0)} against the sky over it ${sky.toFixed(0)}`);
  // the physics behind it: water's reflectance rising toward grazing, flat (Fresnel's own) and rough (averaged over the
  // facets the eye sees, Cox-Munk's slopes)
  assert.ok(Math.abs(fresnel(1) - 0.0201) < 1e-3 && fresnel(0.05) > 0.7 && fresnel(0.001) > 0.98);
  const o = [0, 0, 0], at = (mu) => { roughRefl(mu, Math.sqrt(coxMunk(7)), o); return o[0] + o[1]; };
  assert.ok(at(0.9) < 0.03 && at(0.3) < at(0.1) && at(0.1) < at(0.01), `rough: ${at(0.9).toFixed(3)} ${at(0.3).toFixed(3)} ${at(0.1).toFixed(3)} ${at(0.01).toFixed(3)}`);
  assert.ok(at(0.01) > 0.3 && at(0.01) < 0.7, 'at grazing a rough sea reflects about half the sky (the facets it shows lean toward the eye)');
});

test('a craft\'s shadow on deep water is faint and soft; on a shallow floor it is the floor\'s', () => {
  // the water's own light: the sun's share a shadow takes away (the column's, and the floor's where it's seen)
  const out = [0, 0, 0], skyC = [120, 170, 255];
  const share = (depth) => {
    const W = [0, 0, 0], bed = waterBody(depth, 0.9, 0.95, 0.2, W);
    seaLight(W[0], W[1], W[2], bed, 0, 0, 1, 0, 0, 1, -0.5, 0, -0.866, 0.3, 0.2, 0.93, 0.02, skyC, 0.8, 1, 0, out);
    return SD.SUN_SHARE;
  };
  assert.ok(share(4000) < 0.35, `deep water: a shadow takes ${share(4000).toFixed(2)} of its light`);
  assert.ok(share(1.5) > 0.55, `a meter and a half over sand: ${share(1.5).toFixed(2)}`);
  // in the picture: a skiff's shadow, 30 m over deep water at a high sun, darkens the water by a fifth at most
  const { scene, b } = damian(HIGH_SUN), cam = camAt(b, -4000, 9500, 30, Math.PI, -0.75);
  const ship = { id: 'own', mesh: 'skiff', p: cam.p, f: cam.f, r: cam.r, u: cam.u };
  const A = lumaOf(draw(new SpaceRenderer(), scene, cam)), B = lumaOf(draw(new SpaceRenderer(), scene, cam, { casters: [ship] }));
  let darkest = 1, shaded = 0;
  for (let k = 0; k < A.length; k++) { if (A[k] < 8) continue; const q = B[k] / A[k]; if (q < darkest) darkest = q; if (q < 0.97) shaded++; }
  assert.ok(shaded > 50, `a shadow there: ${shaded} pixels`);
  assert.ok(darkest > 0.78, `faint on deep water: the darkest ${(darkest * 100).toFixed(0)}% of the unshadowed`);
});

test('turquoise only over a shallow floor: deep open water navy, Damian\'s plateau blue, the reef\'s lagoon turquoise', () => {
  const W = [0, 0, 0];
  waterBody(4000, 0.8, 0.9, 0.3, W);
  assert.deepEqual(W.map(Math.round), DEEP.map(Math.round), 'deep water: its own navy');
  assert.ok(W[2] > 2 * W[1] && W[1] > 2 * W[0]);
  waterBody(27, 0.8, 0.9, 0.3, W); // (the plateau the coast stands on, by Damian's depth model)
  assert.ok(W[2] > 1.6 * W[1], `27 m: blue, ${W.map(Math.round)}`);
  waterBody(4, 0.8, 0.9, 0.3, W);
  assert.ok(W[1] > 1.5 * W[0] && W[1] > 0.75 * W[2] && W[1] > 90, `4 m over sand: turquoise, ${W.map(Math.round)}`);
  // in the picture at a high sun: the open sea far from the reef blue, the lagoon by the reef green-blue
  const { scene, b } = damian(HIGH_SUN), R = draw(new SpaceRenderer(), scene, camAt(b, -4000, 9500, 54, Math.PI, -0.35));
  let r = 0, g = 0, bl = 0, n = 0;
  for (let y = 120; y < 180; y++) for (let x = 40; x < 280; x++) { const k = (y * R.w + x) * 4; if (R.depth[y * R.w + x] <= 0) continue; r += R.bytes[k]; g += R.bytes[k + 1]; bl += R.bytes[k + 2]; n++; }
  assert.ok(n > 1000 && bl > 1.4 * g, `open water 10 km off the reef: ${(r / n).toFixed(0)}, ${(g / n).toFixed(0)}, ${(bl / n).toFixed(0)}`);
  assert.ok(coastBed(-75, 20, 27) > -16 && coastBed(-75, 20, 27) < -2, 'the lagoon a few meters deep');
});

test('Codex\'s coast as Codex placed it: Blackwater 4 km west of the reef\'s north, the reef\'s ridge east of the lagoon', () => {
  assert.equal(BLACKWATER.x, -4000);
  assert.equal(BLACKWATER.y, 42000);
  assert.deepEqual([DAMIAN_COAST.sites.storm.x, DAMIAN_COAST.sites.storm.y], [BLACKWATER.x, BLACKWATER.y]);
  assert.equal(DAMIAN_COAST.sites.lookout.x, -4000);
  // (Codex's x ran west on the world: its ridge at x −112 there is 112 m east here)
  let best = { h: -1e9 };
  for (let x = -300; x <= 300; x += 4) { const h = coastBed(x, 85, 156); if (h > best.h) best = { x, h }; }
  assert.ok(best.x > 60 && best.x < 160, `the ridge east of the middle: at x ${best.x}`);
  // the storm's wind still blows from the southeast quarter of Codex's west (its heading mirrored: π − θ)
  assert.ok(Math.abs(Math.cos(BLACKWATER.dir) + Math.cos(-0.63)) < 1e-12 && Math.abs(Math.sin(BLACKWATER.dir) - Math.sin(-0.63)) < 1e-12);
});

test('clouds over the sea: the trades\' fair-weather cumulus as much as the look says, and Blackwater\'s storm, one sheet from orbit and from under it', () => {
  const { scene, b } = damian(HIGH_SUN), K = cloudsOf(b, bodyTexture(b.b, scene.texSeed));
  assert.ok(K.cu > 0.15 && Math.abs(K.cuMean / K.cu - 1) < 0.35, `cumulus: the look's ${K.cu}, its field's mean ${K.cuMean.toFixed(3)}`);
  // Blackwater's middle: overcast; the reef's sky: broken, not empty; the same cover from a pixel 2 km wide as the mean
  const F = coastFrame(b), [e1, e2, ax] = b.basis, up = (x, y) => { const n = coastToBody(b, x, y); return [v3.dot(n, e1), v3.dot(n, e2), v3.dot(n, ax)]; };
  const uv = (t) => [(((Math.atan2(t[1], t[0]) / (2 * Math.PI)) * 384) % 384 + 384) % 384, (Math.asin(t[2]) / Math.PI + 0.5) * 191];
  const at = (x, y, foot) => { const t = up(x, y), [fu, fv] = uv(t); return cloudAt(K, 0, fu, fv, t[0], t[1], t[2], foot); };
  assert.ok(at(BLACKWATER.x, BLACKWATER.y, 50) > 0.95, 'the storm overhead at its middle');
  let cov = 0, n = 0;
  for (let y = -6000; y <= 6000; y += 211) for (let x = -6000; x <= 6000; x += 211) { cov += at(x, y, 30); n++; }
  assert.ok(cov / n > 0.08 && cov / n < 0.45, `the reef's sky ${((cov / n) * 100).toFixed(0)}% cloud`);
  void F;
  // from low over the sea: clouds in the sky over the reef (pixels of the sky not the clear sky's color)
  const r = new SpaceRenderer(), R = draw(r, scene, camAt(b, 0, -150, 19, -0.56, 0.25));
  const hy = horizonRow(r, 160), clear = [...R.bytes.slice(0, 4)];
  let cloudy = 0, skyPx = 0;
  for (let y = 0; y < Math.max(1, hy - 2); y++) for (let x = 0; x < R.w; x++) {
    const k = (y * R.w + x) * 4, gr = R.bytes[k + 1], bl = R.bytes[k + 2];
    skyPx++; if (bl - gr < 60) cloudy++; // (a cloud: gray or white, where the clear sky is blue)
  }
  void clear;
  assert.ok(skyPx > 1000 && cloudy / skyPx > 0.03, `clouds in the sky from 19 m: ${((cloudy / skyPx) * 100).toFixed(1)}% of it`);
});

test('steady as the camera turns and flies: hardly a pixel of the sea flashes from frame to frame', () => {
  const { scene, b } = damian(LOW_SUN), runs = [['yaw 0.3°/frame at 200 m', 200, 0, 0.3, 0.004], ['fly 200 m/s at 30 m', 30, 200, 0, 0.03]];
  for (const [name, h, v, yaw, limit] of runs) {
    const r = new SpaceRenderer(), F = [], S = [];
    for (let i = 0; i < 12; i++) {
      advance(scene, LOW_SUN + i / 30);
      const cam = camAt(b, -790 + (v * i) / 30, -690, h, -0.3 + (yaw * i * Math.PI) / 180, -0.15), craft = { fr: { kind: 'spin', id: b.id }, v: [v / 1000, 0, 0] };
      const R = draw(r, scene, cam, { t: 40 + i / 30, craft });
      F.push(lumaOf(R)); S.push(Uint8Array.from(R.depth, (z) => (z > 0 ? 1 : 0)));
    }
    let n = 0, flash = 0;
    for (let i = 1; i + 1 < F.length; i++) for (let k = 0; k < F[i].length; k++) {
      if (!S[i][k]) continue;
      const a = F[i - 1][k], c = F[i][k], e = F[i + 1][k];
      n++; if ((c - a > 24 && c - e > 24) || (a - c > 24 && e - c > 24)) flash++;
    }
    assert.ok(flash / n < limit, `${name}: ${((flash / n) * 100).toFixed(3)}% flash`);
  }
});
