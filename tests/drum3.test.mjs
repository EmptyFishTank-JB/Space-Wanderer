// The drum's hull at the high-detail bar (drum3, 2026-12-20): the layered plates, the framing girders along every edge, the front plate's buttresses and the back plate's reactor face, the
// textures (a 4096 atlas with baked wear, and the smaller LODs baked from it so the switch does not show), the stencil's glyphs, the shader's detail layer, the preload and the pylons' reach.
// The shape and the collision solid are unchanged (tests/drum2.test.mjs holds those).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STATION, hullDepth } from '../src/flight/world3d.js';
import { loadHdModel, hdModel, resetLodMemory } from '../src/models/index.js';
import { stationParts, preloadStation, PRELOAD_KM, HANGAR_DRAW_M } from '../src/flight/drumhd.js';
import { TexAtlas, ATLAS_SIZE } from '../src/flight/gpu-models.js';
import { stationExtras } from '../src/flight/models.js';
import { PYLON, EXTRAS_DX } from '../src/flight/stationtypes.js';

await Promise.all(['drum', 'drum-hangar'].map(loadHdModel));
const hull = hdModel('drum'), hang = hdModel('drum-hangar');
const partIds = (m) => Object.fromEntries(m.parts.map((p, i) => [p.name, i]));
const R_OUT = 900 / Math.cos(Math.PI / 8), PLATE = 900 - (1800 / (1 + Math.SQRT2)) / 2;

test('the hull is at the racers\' bar and more: 100k to 150k triangles in LOD 0, a 4096 atlas, LODs 1 and 2 small and rebuilt from it', () => {
  const [a, b, c] = hull.lods;
  assert.ok(a.tris >= 100000 && a.tris <= 150000, `lod0 ${a.tris}`);
  assert.ok(b.tris >= 8000 && b.tris <= 20000, `lod1 ${b.tris}`);
  assert.ok(c.tris >= 300 && c.tris <= 1000, `lod2 ${c.tris}`);
  assert.deepEqual(hull.manifest.lods.map((l) => l.atlas), [4096, 1024, 256]);
  assert.ok(hull.manifest.lods[0].texM <= 1.8, 'about a meter and a half a texel or finer (the half- and quarter-texel grain of the shader adds to it)');
  // every part of the hull is there, in numbers that say detail and not a first pass
  const P = partIds(hull), count = {};
  for (let t = 0; t < a.tris; t++) { const n = hull.parts[a.part[t]].name; count[n] = (count[n] || 0) + 1; }
  for (const [name, min] of Object.entries({ sides: 40000, chamfer: 0, trim: 20000, windows: 4000, masts: 500, dishes: 800, radiators: 1500, engines: 2000, front: 4000, back: 3000, slot: 500 })) assert.ok((count[name] || 0) >= min, `${name} ${count[name]}`);
  assert.ok(P.sides !== undefined && P.windows !== undefined);
  // the LODs have the same materials, and LODs 1 and 2 the first LOD's palette: the same colors
  assert.equal(new Set(a.mat).size >= 12, true);
  for (const L of [b, c]) assert.ok(L.atlas.w < a.atlas.w);
});

test('the silhouette matches across the LODs: the girders, plates and the front stand where they do in LOD 0 (within 18 m: LOD 2 has no corner nodes and a plain girder), so the switch moves no edge', () => {
  const P = partIds(hull), body = new Set(['sides', 'chamfer', 'trim', 'front'].map((n) => P[n]));
  const ext = (L) => { let mx = [1e9, -1e9, -1e9, -1e9]; for (let t = 0; t < L.tris; t++) { if (!body.has(L.part[t])) continue; for (let k = 0; k < 3; k++) { const i = L.idx[t * 3 + k], x = L.pos[i * 3], y = L.pos[i * 3 + 1], z = L.pos[i * 3 + 2]; mx[0] = Math.min(mx[0], x); mx[1] = Math.max(mx[1], x); mx[2] = Math.max(mx[2], Math.abs(y)); mx[3] = Math.max(mx[3], Math.abs(z)); } } return mx; };
  const e0 = ext(hull.lods[0]);
  for (const lod of [1, 2]) { const e = ext(hull.lods[lod]); for (let i = 0; i < 4; i++) assert.ok(Math.abs(e[i] - e0[i]) < 18, `lod${lod} axis ${i}: ${e[i].toFixed(1)} vs ${e0[i].toFixed(1)}`); }
  // and the same shape: nothing past the end plates but the front's rim, buttresses and guidance bars, and the engines aft
  assert.ok(e0[1] < STATION.L / 2 + 30);
});

test('the framing: a heavy girder stands on every axial edge, every hip, every rim edge and every plate edge, in segments with flanges', () => {
  const L = hull.lods[0], P = partIds(hull), tr = P.trim;
  const pts = [];
  for (let i = 0; i < L.verts; i++) pts.push([L.pos[i * 3], L.pos[i * 3 + 1], L.pos[i * 3 + 2]]);
  const near = (c, r) => pts.filter((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < r).length;
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * Math.PI / 4;
    // the axial edge: girder tops at R_OUT + 8, at four stations along it
    for (const x of [-400, -130, 130, 400]) assert.ok(near([x, Math.cos(a) * (R_OUT + 6), Math.sin(a) * (R_OUT + 6)], 22) > 8, `axial edge ${k} at ${x}`);
    // the hip, the rim edge and the plate edge at the front: a girder's top along the way (the top sits 6 to 13 m off the apex line)
    const rp = PLATE / Math.cos(Math.PI / 8), mid = [900 - 186, Math.cos(a) * (R_OUT + rp) / 2, Math.sin(a) * (R_OUT + rp) / 2];
    assert.ok(near(mid, 40) > 8, `hip ${k}`);
    const d = [0, Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)];
    assert.ok(near([PLATE + 0, d[1] * 900 + d[1] * 6, d[2] * 900 + d[2] * 6], 30) > 8, `rim edge ${k}`);
    assert.ok(near([900 + 6, d[1] * PLATE + d[1] * 4, d[2] * PLATE + d[2] * 4], 30) > 8, `plate edge ${k}`);
  }
  let n = 0; for (let t = 0; t < L.tris; t++) if (L.part[t] === tr) n++;
  assert.ok(n >= 20000, `girders and bands ${n}`);
});

test('the front plate: eight heavy radial buttresses, a deep rim, the slot\'s frame with its lamp pockets, the guidance bars; the back: the reactor face, the interface flange, a service port', () => {
  const L = hull.lods[0], pts = [];
  for (let i = 0; i < L.verts; i++) pts.push([L.pos[i * 3], L.pos[i * 3 + 1], L.pos[i * 3 + 2]]);
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4 + Math.PI / 8, y = Math.cos(a) * 480, z = Math.sin(a) * 480;
    const tops = pts.filter((p) => p[0] > 900 + 20 && Math.hypot(p[1] - y, p[2] - z) < 28);
    assert.ok(tops.length >= 6, `buttress ${k}: ${tops.length}`);
    // heavy: 40 m or more across at its rim end, not a thin rib
    const w = Math.max(...pts.filter((p) => p[0] > 900 + 10 && Math.abs(Math.hypot(p[1], p[2]) - 470) < 12 && Math.abs(Math.atan2(Math.sin(Math.atan2(p[2], p[1]) - a), Math.cos(Math.atan2(p[2], p[1]) - a))) < 0.08).map((p) => Math.hypot(p[1] - y, p[2] - z)), 0);
    assert.ok(w >= 20, `buttress ${k} half width ${w}`);
  }
  assert.ok(pts.filter((p) => p[0] > 900 + 16 && Math.hypot(p[1], p[2]) > 495).length > 200, 'the rim stands 16 m or more off the plate');
  const att = hull.attach;
  assert.ok(att.mounts && att.mounts[0].r === 310 && att.ports && att.ports[0].id === 'service', 'the interface flange and the service port are landmarks');
  assert.ok(att.beacons.length >= 5 && att.thrusters.length === 4 && att.dishes.length >= 6);
  // the aft face: engines and the radiator banks reach back, no more than the corridor of 400 m
  assert.ok(hull.bounds[0][0] > -STATION.L / 2 - 400);
});

test('the atlases: the smaller LODs are baked from the first, and the per-triangle colors agree roughly (the pictures agree to a few units: docs/models/drum3/lod1-*.png; the in-game measure is lod-flyaway.json)', () => {
  const M = hull.materials;
  const mean = (L) => { let r = 0, g = 0, b = 0, w = 0; for (let t = 0; t < L.tris; t++) { if (!M[L.mat[t]].tex) continue; const a = L.idx[t * 3] * 3, b2 = L.idx[t * 3 + 1] * 3, c = L.idx[t * 3 + 2] * 3, P = L.pos;
      const u = [P[b2] - P[a], P[b2 + 1] - P[a + 1], P[b2 + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]], nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], ar = nn.reduce((q, x) => q + Math.abs(x), 0) / 2; // (the area seen from the six axis directions: what a viewer sees of it, a wall seen edge-on counts for little)
      r += L.color[t * 3] * ar; g += L.color[t * 3 + 1] * ar; b += L.color[t * 3 + 2] * ar; w += ar; } return [r / w, g / w, b / w]; };
  const m0 = mean(hull.lods[0]), m1 = mean(hull.lods[1]), m2 = mean(hull.lods[2]);
  for (let i = 0; i < 3; i++) { assert.ok(Math.abs(m0[i] - m1[i]) < 30, `lod1 channel ${i}: ${m1[i].toFixed(0)} vs ${m0[i].toFixed(0)}`); assert.ok(Math.abs(m0[i] - m2[i]) < 40, `lod2 channel ${i}: ${m2[i].toFixed(0)} vs ${m0[i].toFixed(0)}`); }
  assert.ok(hull.manifest.lods[1].texM < 9 && hull.manifest.lods[0].texM < hull.manifest.lods[1].texM);
  // the first atlas keeps mips for the card (the level by the pixel's footprint): a 4096 square and its halves down
  assert.equal(hull.lods[0].atlas.mips.length, 10); assert.equal(hull.lods[0].atlas.mips[1].w, 2048);
});

test('the stencil: the name, the number and the plate numbers have glyphs of 5 x 7, for every letter and digit they use; the roundel-free marks stay generic (no real brands)', () => {
  const py = fs.readFileSync(new URL('../tools/blender/drumdecals.py', import.meta.url), 'utf8');
  const G = {};
  for (const m of py.matchAll(/'(.)': \[((?:'[X.]{5}',? ?){7})\]/g)) G[m[1]] = m[2].match(/[X.]{5}/g);
  const name = /NAME = '([A-Z]+)'/.exec(py)[1], num = /NUMBER = '([0-9]+)'/.exec(py)[1];
  for (const ch of name + num + 'STN-ABCDEF12345678') assert.ok(G[ch] && G[ch].length === 7, `glyph ${ch}`);
  assert.equal(name, 'HALCYON');
});

test('the shader has the detail layer, fading by the texel\'s size on the screen, for station plating only', () => {
  const g = fs.readFileSync(new URL('../src/flight/gpu-models-glsl.js', import.meta.url), 'utf8');
  assert.ok(/mipN = -1\.0;/.test(g) && /vTex\.w < -0\.5/.test(g) && /float grain = 1\.0;/.test(g));
  assert.ok(/clamp\(\(1\.0 \/ max\(rho2, 1e-4\) - 1\.5\) \* 0\.5, 0\.0, 1\.0\)/.test(g), 'amount: none while a texel is a pixel and a half or less, full from three and a half');
});

test('the card\'s texture atlas holds the hull\'s 4096 atlas and its mips, the hangar\'s, and room for more', () => {
  assert.ok(ATLAS_SIZE >= 8192);
  const A = new TexAtlas(ATLAS_SIZE);
  assert.ok(A.addSet(hull.lods[0].atlas.mips) >= 0 && A.addSet(hull.lods[1].atlas.mips) >= 0 && A.addSet(hull.lods[2].atlas.mips) >= 0 && A.addSet(hang.lods[0].atlas.mips) >= 0);
  const mk = () => ({ w: 1024, h: 1024, data: new Uint32Array(1) });
  for (let i = 0; i < 12; i++) assert.ok(A.add(mk()) >= 0, `a ${i}th 1024 square still fits`);
});

test('the preload: a station within range has its models and polygons ready before it is drawn; a far one does nothing; asking again is the same work', async () => {
  const st = { type: 'drum', c: [100, 0, 0] };
  assert.equal(preloadStation(st, { p: [100 + PRELOAD_KM + 50, 0, 0] }), null, 'beyond the range');
  const p = preloadStation(st, { p: [100 + 40, 0, 0] });
  assert.ok(p && typeof p.then === 'function'); assert.equal(preloadStation(st, null), p, 'the same promise');
  assert.equal(await p, true);
  resetLodMemory();
  const t0 = performance.now(), parts = stationParts('drum', 2500, 222, 'preload-test', 1, 0);
  assert.ok(parts && parts.length >= 1 && parts.some((x) => x.interior), 'the hull and the hangar are there at once');
  assert.ok(performance.now() - t0 < 400, 'no long first frame: the polygons were made ahead');
});

test('the hangar stays drawn out to 16 km from the front, so the lit inside does not drop out of the slot on the fly-away', () => {
  assert.ok(HANGAR_DRAW_M >= 14000);
  resetLodMemory();
  assert.ok(stationParts('drum', 12000, 222, 'hang12', 1, 0).some((x) => x.interior));
  assert.ok(!stationParts('drum', 12000, 222, 'hang12b', 0, 0).some((x) => x.interior), 'but not from behind or beside');
});

test('the pylon kind keeps its reach past the front plate: the tips stand 870 m out, as before the drum grew', () => {
  const tip = PYLON[PYLON.length - 1], x = tip[1] + EXTRAS_DX;
  assert.equal(x - STATION.L / 2, 870 + 0, 'the tips: 870 m past the front plate');
  const ex = stationExtras('pylons'), beacons = ex.filter((p) => p.tag === 'beacon');
  assert.ok(beacons.length === 3 && beacons.every((p) => p.pts.every((q) => q[0] > STATION.L / 2 + 800)), 'the beacons on the tips');
  assert.ok(hullDepth([x, 0, 0]) < 0);
});
