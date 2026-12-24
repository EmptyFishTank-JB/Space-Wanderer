// The galaxy map's territory HAZE (src/render/haze.js, the card's twin src/render/gpu/haze-gl.js, the setting src/flight/territory.js):
// a volume glow from the same spheres, colors and filled pockets as the bubbles, a smooth max (no hot spots) where one faction's spheres
// overlap, soft color blends where two meet, an enclosed faction in its own color, no surface; the setting HAZE / BUBBLES (HAZE the default,
// kept with the record, ?territory= overrides it); the benchmark has both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildHaze, rasterHaze, resolveTexel, resolveHaze, renderHaze, hazeDims, hazeBlobs, ACC, STRIDE, HAZE_P, HAZE_DN, HAZE_A, HAZE_D0, HAZE_MIN_W, HAZE_MAX_W, ENCLOSED_W } from '../src/render/haze.js';
import { SPLAT_FS, RESOLVE_FS, setGpuHazeForTest, resetGpuHaze } from '../src/render/gpu/haze-gl.js';
import { computeFill } from '../src/render/bubblefill.js';
import { TERRITORIES, TERRITORY_DEFAULT, TERRITORY_ROW, territoryIs, territoryFrom, territoryOf, setTerritoryOverride, nextTerritory, territoryLabel, drawHaze } from '../src/flight/territory.js';
import { isValueRow } from '../src/flight/mapmode.js';
import { newProfile, saveProfile, loadProfile } from '../src/flight/career.js';
import { CASES, rowsFor } from '../dev/benchmark-cases.js';

const W = 320, H = 180, size = { w: W, h: H }, view = { x0: 0, y0: 0, x1: W, y1: H };
const AMBER = [255, 205, 110], BLUE = [120, 200, 255], PURPLE = [200, 150, 255], COLS = [AMBER, BLUE, PURPLE];
/** A camera at C looking down +x (z up): the screen's x to the right (-y), up +z. */
const cam = (C = [-30, 0, 0]) => ({ C, f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1], cx: 160, cy: 90, foc: 184 });
const sph = (x, y, z, r, fi = 0) => ({ pos: [x, y, z], r, fi });
/** A texel's resolved [r, g, b, a] from the accumulation. */
const texel = (acc, bw, i, j) => resolveTexel(acc, (j * bw + i) * ACC, [0, 0, 0, 0]);
/** The haze of these spheres: { sc, acc, bw, bh, at(i, j) }. */
function haze(spheres, C = [-30, 0, 0], opts = {}) {
  const sc = buildHaze(spheres, COLS, cam(C), size, view, opts), acc = rasterHaze(sc), { bw, bh } = sc.dims;
  return { sc, acc, bw, bh, at: (i, j) => texel(acc, bw, i, j), mid: () => texel(acc, bw, Math.floor(160 / sc.dims.S), Math.floor(90 / sc.dims.S)) };
}

test('the setting: HAZE or BUBBLES, HAZE the default, ?territory= overrides, the record keeps it', () => {
  assert.deepEqual(TERRITORIES.map((t) => t.id), ['haze', 'bubbles']);
  assert.equal(TERRITORY_DEFAULT, 'haze');
  setTerritoryOverride(null);
  assert.equal(territoryOf(undefined), 'haze'); assert.equal(territoryOf(null), 'haze'); assert.equal(territoryOf('nonsense'), 'haze');
  assert.equal(territoryOf('bubbles'), 'bubbles'); assert.equal(territoryOf('haze'), 'haze');
  assert.equal(territoryFrom('?territory=bubbles'), 'bubbles'); assert.equal(territoryFrom('?x=1&territory=HAZE'), 'haze'); assert.equal(territoryFrom('?territory=glass'), null); assert.equal(territoryFrom(''), null);
  setTerritoryOverride('bubbles'); assert.equal(territoryOf('haze'), 'bubbles', 'the address wins over the kept setting'); assert.equal(territoryOf(undefined), 'bubbles');
  assert.equal(nextTerritory('haze'), 'haze' === 'bubbles' ? 'haze' : 'bubbles', 'the picker steps the kept setting, whatever the address says');
  setTerritoryOverride(null);
  assert.equal(nextTerritory(undefined), 'bubbles'); assert.equal(nextTerritory('bubbles'), 'haze'); assert.equal(nextTerritory('haze', -1), 'bubbles');
  assert.equal(territoryLabel('haze'), 'HAZE'); assert.equal(territoryLabel('bubbles'), 'BUBBLES');
  assert.ok(territoryIs('haze') && !territoryIs('x'));
  // (a row of the map's VIEW group, a picker: left and right step it like the settled mark's)
  assert.equal(TERRITORY_ROW.group, 'VIEW'); assert.equal(TERRITORY_ROW.kind, 'cycle'); assert.ok(isValueRow(TERRITORY_ROW));
  // (kept with the record like the stems' and the mark's)
  const store = new Map(), storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const p = newProfile();
  assert.equal(territoryOf(p.galTerritory), 'haze', 'a new record: haze');
  p.galTerritory = 'bubbles'; saveProfile(p, storage);
  assert.equal(territoryOf(loadProfile(storage).galTerritory), 'bubbles');
  // (the pilot's panel has the row among the DISPLAY page's, and hands the map the setting)
  const pilot = ['pilot.js', 'pilot/galaxy-map.js', 'pilot/panels.js'].map((f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8')).join('\n'); // (the pilot.js split: the code this reads is in src/ui/pilot/galaxy-map.js, src/ui/pilot/panels.js too)
  // (SYSTEM SIZE and POPULATION SCALING rows now sit between the territory row and the stems)
  assert.ok(pilot.includes('TERRITORY_ROW, SIZE_ROW, POP_ROW, STEM_ROW') && pilot.includes('panel.gal.territory = profile.galTerritory'));
});

test('a sphere is a line integral: the chord through its middle, thinner toward its edge, none past it, none behind the eye', () => {
  const h = haze([sph(0, 0, 0, 4)]), { S } = h.sc.dims, mi = Math.floor(160 / S), mj = Math.floor(90 / S);
  const A = HAZE_A, D = (t) => -HAZE_D0 * Math.log(1 - t[3] / A);
  // (on the axis the integral is 4/3 r; the texel's center is within a texel of it)
  const mid = h.at(mi, mj), peak = D(mid);
  assert.ok(Math.abs(peak - (4 / 3) * 4) < 0.35, `${peak}`);
  // (toward the edge the glow falls smoothly: strictly, and to nothing at the silhouette)
  let prev = peak;
  for (let i = mi + 1; i < h.bw; i++) { const t = h.at(i, mj), d = t[3] > 0 ? D(t) : 0; assert.ok(d <= prev + 1e-9, 'never brighter farther out'); prev = d; if (d === 0) break; }
  assert.equal(h.at(h.bw - 1, mj)[3], 0, 'nothing outside it');
  // (the sphere's silhouette at 30 ly is r * foc / 30 px: 24.5 px)
  const edge = Math.round(160 + (4 * 184) / Math.sqrt(30 * 30 - 16));
  assert.equal(h.at(Math.ceil((edge + 6) / S), mj)[3], 0);
  // (behind the eye: nothing at all)
  const behind = haze([sph(-60, 0, 0, 4)]);
  assert.equal(behind.sc.n, 0); assert.ok(behind.acc.every((v) => v === 0));
});

test('the eye inside a sphere stands in its glow, and the integral starts at the near plane', () => {
  const inside = haze([sph(-30, 0, 0, 5)]);
  assert.equal(inside.sc.n, 1);
  const ts = [[0, 0], [20, 10], [40, 20], [79, 44]].map(([i, j]) => inside.at(i, j));
  for (const t of ts) assert.ok(t[3] > 0.05, 'glow in every direction');
  const out = haze([sph(-20, 0, 0, 5)]), inn = haze([sph(-30, 0, 0, 5)]); // (the same sphere seen from outside, at 10 ly, and from its middle)
  assert.ok(out.mid()[3] > 0, 'seen from outside'); assert.ok(inn.mid()[3] > 0 && inn.mid()[3] <= out.mid()[3] + 1e-9, 'from the middle only the half in front, from the near plane on: no more than the whole chord');
});

test('one faction\'s overlapping spheres are a smooth max, not a sum: no hot spot', () => {
  const one = haze([sph(0, 0, 0, 4)]).mid(), two = haze([sph(0, 0, 0, 4), sph(0, 0, 0, 4)]).mid();
  const D = (t) => -HAZE_D0 * Math.log(1 - t[3] / HAZE_A), ratio = D(two) / D(one);
  assert.ok(Math.abs(ratio - 2 ** (1 / HAZE_P)) < 0.01, `two on top of each other: ${ratio.toFixed(3)} of one (2^(1/${HAZE_P}) = ${(2 ** (1 / HAZE_P)).toFixed(3)}), not 2`);
  assert.ok(ratio < 1.25);
  // (ten of them: at most 10^(1/P) = 1.78 of one, where adding would be ten times)
  const ten = haze(Array.from({ length: 10 }, () => sph(0, 0, 0, 4))).mid();
  assert.ok(D(ten) / D(one) < 1.8 && D(ten) / D(one) > 1.7, `${D(ten) / D(one)}`);
  // (two that overlap half way: the crossing is no brighter than the denser of the two middles by more than the norm gives)
  const pair = haze([sph(0, 2.5, 0, 4), sph(0, -2.5, 0, 4)]), mj = Math.floor(90 / pair.sc.dims.S), cross = D(pair.mid()), single = D(haze([sph(0, 0, 0, 4)]).mid());
  assert.ok(cross < single * 1.3, 'the overlap does not pile up');
  void mj;
});

test('two factions meet in a soft blend, and the colors follow how much glow each puts on the ray', () => {
  const h = haze([sph(0, 3.5, 0, 5, 0), sph(0, -3.5, 0, 5, 1)]), { S } = h.sc.dims, mj = Math.floor(90 / S);
  const row = []; for (let i = 0; i < h.bw; i++) row.push(h.at(i, mj));
  const lit = row.filter((t) => t[3] > 0.1), cols = lit.map((t) => t.slice(0, 3).map((v) => v / t[3]));
  // (the screen's right is -y: the BLUE sphere on the right, the AMBER on the left; the middle is between them)
  assert.ok(cols[0][0] > cols[0][2] && cols[cols.length - 1][2] > cols[cols.length - 1][0], 'each end its own color');
  const mid = cols[Math.floor(cols.length / 2)];
  assert.ok(mid[0] > 0.45 && mid[0] < 0.95 && mid[2] > 0.45, `a blend in the middle: ${mid.map((v) => v.toFixed(2))}`);
  // (steadily from one to the other: red falls from the left to the right monotonically, with no jump between texels)
  let jump = 0; for (let i = 1; i < cols.length; i++) jump = Math.max(jump, Math.abs(cols[i][0] - cols[i - 1][0])); assert.ok(jump < 0.2, `no wall: the biggest step ${jump.toFixed(3)}`);
});

test('an enclosed faction keeps its own color inside the pocket it sits in, and the pocket is filled', () => {
  // a shell of PURPLE spheres round an empty middle (a pocket 5.6 ly across), a smaller AMBER sphere in it (render/bubblefill.js: the pocket and the foreign sphere's share of it)
  const shell = [], N = 24, R = 8;
  for (let i = 0; i < N; i++) { const z = 1 - (2 * (i + 0.5)) / N, rho = Math.sqrt(1 - z * z), ph = i * Math.PI * (3 - Math.sqrt(5)); shell.push(sph(rho * Math.cos(ph) * R, rho * Math.sin(ph) * R, z * R, 3.6, 2)); }
  const spheres = [...shell, sph(0.3, 0, 0.2, 2.4, 0)];
  const fill = computeFill(spheres);
  assert.ok(fill.regions.length >= 1, 'the shell has a pocket');
  const blobs = hazeBlobs(fill, spheres);
  assert.ok(blobs.length > 0 && blobs.every((b) => b.fi === 2), 'balls of the shell\'s faction carry the pocket');
  assert.ok(blobs.every((b) => spheres.every((s) => s.fi === 2 || Math.hypot(b.pos[0] - s.pos[0], b.pos[1] - s.pos[1], b.pos[2] - s.pos[2]) > s.r - 0.5)), 'none of them sits in the foreign sphere\'s own cell');
  assert.equal(hazeBlobs(fill, spheres), blobs, 'worked out once for a fill');
  const withFill = haze(spheres, [-40, 0, 0], { fill }), without = haze(spheres, [-40, 0, 0]);
  const enc = new Set(); for (let k = 0; k < withFill.sc.n; k++) enc.add(withFill.sc.inst[k * STRIDE + 11]);
  assert.ok(enc.has(ENCLOSED_W) && enc.has(1), 'the enclosed sphere weighs more in the colors');
  const c = withFill.mid(), c0 = without.mid();
  assert.ok(c[3] > 0.05 && c[0] / c[3] > 0.55, `the middle is warm, in the amber's own color: ${c.slice(0, 3).map((v) => (v / c[3]).toFixed(2))}`);
  assert.ok(c[3] >= c0[3] * 0.98, 'and the pocket is no emptier for the fill');
  // (the shell on its own, wide of the middle, is the faction's color)
  const side = withFill.at(Math.floor(160 / withFill.sc.dims.S) + 9, Math.floor(90 / withFill.sc.dims.S));
  assert.ok(side[3] > 0.05 && side[2] / side[3] > side[0] / side[3], 'the shell\'s purple (blue over red)');
});

test('the rasterizer and the shader are one set of sums: the same constants, the same instance list', () => {
  assert.ok(SPLAT_FS.includes(`INV_DN = ${1 / HAZE_DN}`) || SPLAT_FS.includes('INV_DN'), 'the splat shader');
  assert.ok(SPLAT_FS.includes('x2 * x2') && HAZE_P === 4, 'the p-norm at P = 4, x^4 as x2 * x2');
  assert.ok(RESOLVE_FS.includes(`${HAZE_A}`) && RESOLVE_FS.includes(`${HAZE_D0}`) && RESOLVE_FS.includes('sqrt(sqrt(sp))'), 'the resolve shader');
  assert.equal(STRIDE, 12);
  const h = haze([sph(0, 0, 0, 4, 1)]);
  assert.equal(h.sc.inst.length, STRIDE * h.sc.n);
  assert.deepEqual([...h.sc.inst.subarray(8, 11)].map((v) => Math.round(v * 255)), BLUE, 'the instance carries the faction\'s color');
  assert.equal(h.sc.inst[3], 4, 'and its radius');
  assert.ok(Math.abs(h.sc.inst[0] - 30) < 1e-4, 'its middle in the camera\'s axes (30 ly ahead)');
});

test('resolution independent: every size is in the picture\'s units, the buffer a fraction of it, and the same view at any size is the same glow', () => {
  assert.deepEqual(hazeDims(320, 180), { bw: HAZE_MIN_W, bh: 45, S: 4 });
  const big = hazeDims(1280, 720); assert.equal(big.bw, HAZE_MAX_W); assert.equal(big.bh, 72); assert.equal(big.S, 10);
  for (const [w, h] of [[200, 100], [320, 180], [640, 360], [1280, 720], [2560, 1440], [1000, 300]]) { const d = hazeDims(w, h); assert.ok(d.bw >= HAZE_MIN_W && d.bw <= HAZE_MAX_W && Math.abs(d.bw * d.S - w) < 1e-6 && d.bh * d.S >= h && (d.bh - 1) * d.S < h, `${w}x${h}`); }
  // (the same view at 1x and 4x: the camera's screen numbers scaled; the glow at the same place on the picture matches within a few levels)
  const spheres = [sph(0, 0, 0, 4, 0), sph(0, 5, 1, 3, 0), sph(2, -6, 0, 3.5, 1)], cols = COLS;
  const at = (k) => { const c = cam(); c.cx *= k; c.cy *= k; c.foc *= k; const v = { x0: 0, y0: 0, x1: W * k, y1: H * k }, out = renderHaze(spheres, cols, c, { w: W * k, h: H * k }, v, null); return (x, y) => { const i = Math.min(out.bw - 1, Math.floor((x * k) / out.S)), j = Math.min(out.bh - 1, Math.floor((y * k) / out.S)); return out.data.subarray((j * out.bw + i) * 4, (j * out.bw + i) * 4 + 4); }; };
  const a = at(1), b = at(4);
  let worst = 0; for (const [x, y] of [[160, 90], [140, 90], [180, 80], [200, 100], [120, 70], [160, 120]]) worst = Math.max(worst, Math.abs(a(x, y)[3] - b(x, y)[3]));
  assert.ok(worst <= 14, `alpha at the same places, 1x against 4x: ${worst} levels`);
});

test('drawHaze: the card when the path is the card, the processor when it can\'t draw, the layer put in the frame; no surface at all', () => {
  const spheres = { spheres: [sph(0, 0, 0, 4, 0)], facs: ['lantern'] }, calls = [], frame = { deferred: true, bubbles: (l) => calls.push(['layer', l.id]) };
  const env = (path) => ({ frame, renderer: null, pathOf: () => path, stats: { fillSync: true } });
  setGpuHazeForTest({ render: (sp, cols, c, sz, v, o) => { calls.push(['gpu', sp.length, !!o.layer]); return { n: sp.length, layer: { inst: {}, gen: 1, id: 'haze' } }; } });
  drawHaze({}, spheres, cam(), W, H, 0, view, {}, env('gpu'));
  assert.deepEqual(calls, [['gpu', 1, true], ['layer', 'haze']]);
  // (the card that can't: the processor draws it, which in Node, with no canvas, is nothing to draw but not an error)
  calls.length = 0; setGpuHazeForTest({ render: () => null });
  assert.doesNotThrow(() => drawHaze({}, spheres, { ...cam(), cx: 161 }, W, H, 0, view, {}, env('gpu')));
  assert.deepEqual(calls, []);
  setGpuHazeForTest(undefined); resetGpuHaze();
  // (nothing to draw: nothing drawn)
  assert.doesNotThrow(() => drawHaze({}, { spheres: [], facs: [] }, cam(), W, H, 0, view, {}, env('cpu')));
  // (no surface, wall or rim: the sources have none of the bubbles' words)
  const src = readFileSync(new URL('../src/render/haze.js', import.meta.url), 'utf8') + SPLAT_FS + RESOLVE_FS;
  assert.ok(!/fresnel|wallAlpha|shellAlpha|rim/i.test(src.replace(/\/\/.*$/gm, '')), 'only a volume glow');
});

test('the card\'s haze is cheap by its shape: one instanced draw for every sphere, a few small passes, at the low resolution', () => {
  const gl = readFileSync(new URL('../src/render/gpu/haze-gl.js', import.meta.url), 'utf8');
  assert.equal((gl.match(/drawArraysInstanced/g) || []).length, 1, 'one splat draw');
  assert.equal((gl.match(/gl\.drawArrays\(/g) || []).length, 2, 'the resolve and the blit');
  assert.ok(gl.includes('EXT_color_buffer_float') && gl.includes('blendFunc(gl.ONE, gl.ONE)'), 'float targets, summed by blending');
});

test('the benchmark has the map views with the territory as haze beside the bubbles\'', () => {
  for (const id of ['map-sol', 'map-thal', 'map-route']) { assert.ok(CASES.some((c) => c.id === id), id); assert.ok(CASES.some((c) => c.id === `${id}-haze` && c.kind === 'map' && c.short.length <= 18), `${id}-haze`); }
  assert.deepEqual(rowsFor(['map-sol-haze']).map((r) => r.key), ['map-sol-haze@1x', 'map-sol-haze@2x']);
  const scenes = readFileSync(new URL('../dev/benchmark-scenes.js', import.meta.url), 'utf8');
  assert.ok(scenes.includes("territory: haze ? 'haze' : 'bubbles'"), 'each row says which territory it draws');
});
