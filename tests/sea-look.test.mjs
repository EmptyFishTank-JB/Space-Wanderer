// The oceans rework's surface look on the card (src/flight/sea-look.js, gpu-sea-glsl.js LOOK, gpu-precip.js spriteOf, render-post.js shadowsByFx; docs/oceans/rework/README.md): the sky's share in
// the water by Fresnel, the glitter's facets, the body's light, the haze by the weather's murk, the moon, the spray, the rain's streaks and snow's flakes, no readback for a floating ship's shadow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEA_LOOK, lookFresnel, faceLight, slopeGain, heightLight, seaMurk, hazeK, moonK, h21, facetLevels, facetSlope, beckmann, seaLookFrame, moonOf, lambertPhase, sprayK } from '../src/flight/sea-look.js';
import { SEA_FS_MESH, SEA_FS_FAR, SEA_FS_STORM } from '../src/flight/gpu-sea-glsl.js';
import { SH, packSea } from '../src/flight/gpu-sea.js';
import { spriteOf, PRECIP_VS } from '../src/flight/gpu-precip.js';
import { shadowsByFx } from '../src/flight/render-post.js';

test('Fresnel: the sky\'s share rises from 5% looking straight down to two thirds at grazing, never under the physical reflectance, and changes fastest at the angles the sea is seen at', () => {
  assert.ok(Math.abs(lookFresnel(1) - SEA_LOOK.F0) < 1e-12);
  assert.ok(Math.abs(lookFresnel(0) - SEA_LOOK.F90) < 1e-12);
  let last = 1;
  for (let c = 0; c <= 1.0001; c += 0.05) { const F = lookFresnel(c); assert.ok(F <= last + 1e-12, 'falls as the view steepens'); last = F; }
  assert.equal(lookFresnel(0.9, 0.5), 0.5, 'the physical share where it is more');
  // (at 40 degrees over the water, where Schlick's share is flat at 2 to 3%, a slope of 0.1 moves the look's share three times as much: the wave trains read there too)
  const schlick = (c) => 0.02 + 0.98 * (1 - c) ** 5, c0 = Math.sin(40 * Math.PI / 180), c1 = Math.sin((40 + 5.7) * Math.PI / 180);
  assert.ok(lookFresnel(c0) - lookFresnel(c1) > 0.01 && lookFresnel(c0) - lookFresnel(c1) > 3 * (schlick(c0) - schlick(c1)));
  assert.ok(SEA_FS_MESH.includes('float lookFresnel(float c, float F)') && SEA_FS_MESH.includes('Fs = lookFresnel(mu, Fs + Fd) - Fd;'), 'the shader takes the same curve');
});

test('the body\'s light: brighter on the faces turned to the star, held in its range; crests lighter than troughs; the slopes\' gain on the light grows as the pixel widens', () => {
  assert.equal(faceLight(0.6, 0.6), 1);
  assert.ok(faceLight(0.7, 0.6) > 1 && faceLight(0.5, 0.6) < 1);
  assert.equal(faceLight(5, 0), SEA_LOOK.faceMax); assert.equal(faceLight(-5, 0), SEA_LOOK.faceMin);
  assert.ok(heightLight(1, 2) > 1 && heightLight(-1, 2) < 1 && heightLight(0, 2) === 1);
  assert.equal(heightLight(10, 2), 1 + SEA_LOOK.heightK);
  assert.equal(slopeGain(0.1), SEA_LOOK.slopeG);
  assert.ok(Math.abs(slopeGain(5) - SEA_LOOK.slopeG * (1 + SEA_LOOK.slopeFar)) < 1e-12);
  assert.ok(slopeGain(1) > slopeGain(0.5));
});

test('glitter: facet cells of power-of-two sides round the pixel\'s footprint (no swimming), each a normal draw from the hidden slopes, whose mean glint is the rough lobe\'s', () => {
  for (const foot of [0.05, 0.3, 1, 4]) {
    const L = facetLevels(foot);
    assert.ok(Math.abs(Math.log2(L.s0 / 0.02) - Math.round(Math.log2(L.s0 / 0.02))) < 1e-9 && L.s1 === 2 * L.s0 && L.w1 >= 0 && L.w1 < 1);
    assert.ok(L.s0 <= foot * SEA_LOOK.cellK + 1e-12 && L.s1 > foot * SEA_LOOK.cellK - 1e-12);
  }
  // the hash: in [0, 1), the same cell the same facet
  for (let i = 0; i < 200; i++) { const h = h21(i * 1.7, -i * 3.1); assert.ok(h >= 0 && h < 1); }
  assert.deepEqual(facetSlope(3.21, -7.5, 0.5, 0.02), facetSlope(3.4, -7.01, 0.5, 0.02));
  // the facets' slopes have the hidden variance (sig2 / 2 an axis)
  const sig2 = 0.03, N = 40000;
  let sx = 0, sy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < N; i++) { const [a, b] = facetSlope(i + 0.5, (i * 7919) % 1000 + 0.5, 1, sig2); sx += a; sy += b; sxx += a * a; syy += b * b; }
  assert.ok(Math.abs(sx / N) < 0.004 && Math.abs(sy / N) < 0.004);
  assert.ok(Math.abs(sxx / N - sig2 / 2) < sig2 * 0.08 && Math.abs(syy / N - sig2 / 2) < sig2 * 0.08, `per axis ${(sxx / N).toFixed(4)} ${(syy / N).toFixed(4)}`);
  // a half vector tilted tan(theta) = 0.1 from the normal: the facets' mean sharp lobe is the rough one's (sig2 + the facet's own), within a few percent; the facets are many times brighter at a few and dark at most
  const t = 0.1, s2f = SEA_LOOK.facetS2;
  let mean = 0, bright = 0;
  for (let i = 0; i < N; i++) {
    const [a, b] = facetSlope(i + 0.5, (i * 104729) % 977 + 0.5, 1, sig2);
    const hx = t - a, hy = -b, cb = 1 / Math.sqrt(1 + hx * hx + hy * hy), g = beckmann(cb, s2f);
    mean += g; if (g > 4 * beckmann(1 / Math.sqrt(1 + t * t), sig2 + s2f)) bright++;
  }
  mean /= N;
  const rough = beckmann(1 / Math.sqrt(1 + t * t), sig2 + s2f);
  assert.ok(Math.abs(mean / rough - 1) < 0.12, `facets' mean ${mean.toFixed(3)} against the rough lobe ${rough.toFixed(3)}`);
  assert.ok(bright > 0 && bright < N * 0.2, 'a few bright facets, not a smooth blob');
  assert.ok(SEA_FS_MESH.includes('gl = mix(gl, glitter(n, v, L, mu, s2) * lit, LK_GLIT)'), 'the star\'s glint broken into the facets');
});

test('the haze by the weather: a clear day\'s 60 km over the sea (a third of the processor\'s haze), the processor\'s 20 km in murk; the block carries it', () => {
  assert.equal(seaMurk(null), 0);
  assert.ok(Math.abs(hazeK(0) - 1 / 3) < 1e-12 && Math.abs(hazeK(1) - 1) < 1e-12);
  assert.ok(hazeK(seaMurk({ overcast: 1 })) > hazeK(0) && hazeK(seaMurk({ rain: 0.8 })) === 1 && hazeK(seaMurk({ snow: 0.5 })) > 0.5);
  const L = seaLookFrame({ overcast: 0, rain: 0, snow: 0 }, null, 123.4);
  assert.equal(L.hazeK, hazeK(0)); assert.equal(L.moon, null);
  assert.ok(SH.LOOK > SH.LIQ && SH.LOOK3 === SH.LOOK + 2 && SEA_FS_MESH.includes('#define SH_LOOK '), 'the look\'s slots in the block, named in the shader');
});

test('the moon: the brightest lit world in the sky not the sea\'s own (a Lambert sphere), by a night eye\'s brightness, none by day', () => {
  assert.ok(Math.abs(lambertPhase(0) - 1) < 1e-12 && Math.abs(lambertPhase(Math.PI)) < 1e-12);
  const AU = 1.496e8, earth = { id: 'earth', c: [AU, 0, 0], R: 6371, kind: 'planet' }, moonFull = { id: 'luna', c: [AU + 384400, 0, 0], R: 1737, kind: 'moon' };
  const P = [AU + 6371.01, 0, 0], M = moonOf([{ id: 'star', c: [0, 0, 0], R: 696000, kind: 'star' }, earth, moonFull], P, earth, () => 0.12);
  assert.equal(M.id, 'luna');
  assert.ok(M.ratio > 1e-6 && M.ratio < 5e-6, `a full Moon is about 2e-6 of the Sun (${M.ratio.toExponential(2)})`);
  assert.ok(M.D[0] > 0.999);
  const night = seaLookFrame(null, { D: M.D, rgb: [M.ratio, M.ratio, M.ratio] }, 0, -0.3), day = seaLookFrame(null, { D: M.D, rgb: [M.ratio, M.ratio, M.ratio] }, 0, 0.3);
  assert.ok(night.moon && night.moon.k > 0.2 && night.moon.k < 0.6, 'the full Moon a fair share of a night eye\'s full');
  assert.equal(day.moon, null, 'no moon glitter by day');
  assert.ok(moonK(1.5e-3) === 1 && moonK(1e-8) === 0, 'Mavis 1102 over Damian 1020 full; a speck nothing');
});

test('foam and spray: the Jacobian\'s whitecaps stay the sea\'s; the gale tears spray off the high water only, from 15 m/s', () => {
  assert.equal(sprayK(10, 2, 2), 0);
  assert.equal(sprayK(30, -1, 2), 0);
  assert.ok(sprayK(28, 2, 2) > 0.9 && sprayK(20, 1.2, 2) > 0 && sprayK(20, 1.2, 2) < sprayK(28, 1.2, 2));
  assert.ok(SEA_FS_MESH.includes('float foam = foamG(xy, foot, foot0, wfo, shoreF, surfV);'), 'the grids\' foam (the Jacobian) still the base');
  assert.ok(SEA_FS_MESH.includes('spK = smv((Usp - 15.0) / 10.0) * smv((h / max(uS[SH_FLG].z, 0.3) - 0.35) / 0.4)'), 'the shader\'s spray is sprayK');
});

test('the storm\'s towers have ragged walls and its rain is filtered by the march\'s step (no hard shaft, no stair-stepped band over the horizon)', () => {
  assert.ok(SEA_FS_STORM.includes('float twEdge(vec2 p, float z)') && SEA_FS_STORM.includes('c > twEdge(p, z)'), 'the wall\'s threshold moves with the height');
  assert.ok(SEA_FS_STORM.includes('float rainAt(vec2 p, float z, float ds)') && SEA_FS_STORM.includes('max(25.0, 0.045 * s)'), 'finer steps, the curtains\' noise at its mean where a step spans its cells');
  assert.ok(SEA_FS_FAR.includes('lookOn()'), 'the far sea takes the look too');
});

test('rain: thin streaks whose length is the drop\'s motion over the exposure (by its distance and speed), never shorter than a few pixels; snowflakes held to a few pixels, the near ones fainter', () => {
  const f = 290;
  for (const [z, L0] of [[0.5, 60], [3, 12], [15, 2]]) {
    const r = spriteOf(0, z, L0, f);
    assert.equal(r.R, 0.5, 'a pixel wide');
    assert.equal(r.L, Math.max(L0, 3.5));
  }
  assert.ok(spriteOf(0, 15, 0.5, f).aK < spriteOf(0, 3, 12, f).aK, 'a short far streak fainter');
  // (a drop falling 7 m/s, 2 m away, over the 35 ms exposure: its length on the screen)
  const L0 = (7 * 0.035 / 2) * f;
  assert.ok(Math.abs(spriteOf(0, 2, L0, f).L - 35.5) < 0.5);
  for (const z of [0.25, 0.5, 1, 3, 10]) {
    const s = spriteOf(1, z, 30, f);
    assert.ok(s.R <= 1.3 && s.R >= 0.55 && s.L <= 5, `a flake ${z} m off: ${s.R.toFixed(2)} px, a dash ${s.L}`);
  }
  assert.ok(spriteOf(1, 0.25, 0, f).aK < spriteOf(1, 2, 0, f).aK, 'the big near flake fainter');
  assert.ok(PRECIP_VS.includes('R = clamp(0.5 * D, 0.55 * k, 1.3 * k)'), 'the shader\'s flake is spriteOf\'s');
});

test('a floating ship\'s shadow on the card\'s sea takes the card\'s pass, in a race or not: no readback', () => {
  assert.equal(shadowsByFx(false, true, true), true, 'over the card\'s sea out of a race');
  assert.equal(shadowsByFx(true, false, true), true, 'a race\'s effects');
  assert.equal(shadowsByFx(false, false, true), false, 'the processor\'s sea: the processor\'s shadows');
  assert.equal(shadowsByFx(false, true, false), false, 'no effects pass on the card');
  assert.equal(shadowsByFx(false, true, true, ['shadows']), false, 'a check that leaves them out');
});
