// The unified planet terrain (src/flight/gpu-terrain.js, gpu-terrain-glsl.js, gpu-terrain-draw.js, the hooks in render-post.js and render.js; docs/terrain/unified/README.md), as far as Node can see it:
// the cube-sphere (the tangent warp evens the cells, nothing pinches at a pole or a corner, faces meet), the quadtree (a partition of what is in view, neighbors within a level, the split rule is the screen-space
// error, the geomorph's weight), the patches' vertex data in float64 (a vertex is where the world is, neighbors agree on their edge), the height function's JS twin (gpu-terrain-ref.js: only what the card is
// sent) against relief() on worlds of every kind (a world with no plates and craters, a map world's seas, a plate world with islands, rivers and a sea, dry and icy plate worlds), the shaders' layout
// against the module's numbers, and that nothing changes with the flag off. The card's own GLSL is tried in a browser: node tools/terrain-gpu-check.mjs (worst 0.6 m from relief() over 500 points a world).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene, relief, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { facesBuilt, peekTerrain } from '../src/flight/terrain.js';
import * as T from '../src/flight/gpu-terrain.js';
import { terrainAtRef } from '../src/flight/gpu-terrain-ref.js';
import { HEIGHT_LIB, HEIGHT_VS, HEIGHT_FS, TERRAIN_VS, TERRAIN_FS } from '../src/flight/gpu-terrain-glsl.js';
import { EXTRA_SCENES, BENCH_SCENES, altitudeKm } from '../src/bench/scenes.js';

const { N, faceDir, dirToFace } = T;
const sol = getSystem(MW1_SEED, 'real:sol', data.space), S1 = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt), S2 = systemScene(MW1_SEED, mavisAt(MW1_SEED, data.space).systemId, data.space, 0);
const randDirs = (n, seed = 7) => { let s = seed; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); return Array.from({ length: n }, () => { const z = r() * 2 - 1, a = r() * 6.283185307, q = Math.sqrt(1 - z * z); return [q * Math.cos(a), q * Math.sin(a), z]; }); };

test('the cube-sphere: unit directions, the inverse, faces that meet, and no pole', () => {
  for (let f = 0; f < 6; f++) for (const [u, v] of [[0, 0], [-1, -1], [1, 1], [0.3, -0.8], [-1, 0.2]]) {
    const d = faceDir(f, u, v), b = dirToFace(d);
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-12);
    const e = faceDir(b.f, b.u, b.v);
    assert.ok(Math.hypot(e[0] - d[0], e[1] - d[1], e[2] - d[2]) < 1e-12, `face ${f} (${u}, ${v}) round-trips`);
  }
  // two faces meet along their edge: +x at u = 1 and +y at u = 1 (the face's own s axis is x, so u = -1 on +y) share points
  const a = faceDir(0, 1, 0.37), b = dirToFace(a), c = faceDir(b.f, b.u, b.v);
  assert.ok(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) < 1e-12);
  // the poles (+z, -z) are the middle of a face: a cell there is the size of one at the equator's face middle, not pinched
  const area = (f, u, v, h = 1e-3) => { const p = faceDir(f, u, v), q = faceDir(f, u + h, v), r = faceDir(f, u, v + h), A = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], B = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]; return Math.hypot(A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]); };
  const pole = area(4, 0, 0), equator = area(0, 0, 0), corner = area(0, 0.999, 0.999);
  assert.ok(Math.abs(pole / equator - 1) < 1e-9, 'a pole is a face middle like any other');
  // the tangent warp evens the cells' area: the biggest over the smallest is under 1.5, where a normalized cube point's is 5.2
  let lo = Infinity, hi = 0, lo0 = Infinity, hi0 = 0;
  const plain = (f, u, v) => { const [n, s, t] = T.FACES[f], x = n[0] + s[0] * u + t[0] * v, y = n[1] + s[1] * u + t[1] * v, z = n[2] + s[2] * u + t[2] * v, l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
  const parea = (u, v, h = 1e-3) => { const p = plain(0, u, v), q = plain(0, u + h, v), r = plain(0, u, v + h), A = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], B = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]; return Math.hypot(A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]); };
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) { const u = -1 + i / 10 - 1e-9 * (i === 20), v = -1 + j / 10 - 1e-9 * (j === 20), A = area(0, Math.min(0.999, u), Math.min(0.999, v)), P = parea(u, v); lo = Math.min(lo, A); hi = Math.max(hi, A); lo0 = Math.min(lo0, P); hi0 = Math.max(hi0, P); }
  assert.ok(hi / lo < 1.5, `tangent warp: ${(hi / lo).toFixed(2)}`);
  assert.ok(hi0 / lo0 > 4, `a normalized cube point would be ${(hi0 / lo0).toFixed(2)}`);
  assert.ok(corner / equator > 0.65 && corner / equator < 1.05, 'a corner is as dense as a face middle');
});

test('the quadtree: a partition of what is in view, neighbors within a level, the split rule is the error', () => {
  const Rm = 6371e3, E = 9e3;
  const view = (alt, dirTo, focal = 300) => {
    const ed = dirTo, eye = ed.map((x) => x * (Rm + alt)), f = ed.map((x) => -x), r0 = Math.abs(ed[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], r = v3.norm(v3.cross(f, r0)), u = v3.cross(r, f);
    return { Rm, E, eye, f, r, u, focal, W: 320, H: 180, heightM: () => 0, tag: 'test' };
  };
  for (const alt of [2000e3, 300e3, 20e3, 1500, 60]) {
    const V = view(alt, v3.norm([0.4, -0.3, 0.86])), S = T.selectPatches(V);
    assert.ok(S.list.length > 0 && S.list.length <= T.MAX_PATCHES, `${alt}: ${S.list.length} patches`);
    // every direction the eye sees straight down the middle of the view is in exactly one patch
    const cone = randDirs(400).map((d) => v3.norm(v3.add(V.f.map((x) => -x), v3.mul(d, 0.3 * Math.min(alt / Rm, 0.3))))).filter((d) => d[0] * V.f[0] + d[1] * V.f[1] + d[2] * V.f[2] < 0);
    for (const d of cone) {
      const { f, u, v } = dirToFace(d);
      const hit = S.list.filter((p) => p.f === f && u >= T.latU(p.ix * N, p.L) - 1e-12 && u <= T.latU((p.ix + 1) * N, p.L) + 1e-12 && v >= T.latU(p.iy * N, p.L) - 1e-12 && v <= T.latU((p.iy + 1) * N, p.L) + 1e-12);
      // (on a patch's edge, two touch)
      assert.ok(hit.length >= 1 && hit.length <= 4, `${alt} m: a direction in view is in ${hit.length} patches`);
    }
    // the split rule: a patch that is drawn is not nearer than its reach; its parent was nearer than the parent's
    for (const p of S.list) {
      if (p.L < T.maxLevel(Rm)) assert.ok(p.dn >= T.reachM(Rm, p.L, V.focal, S.tau) - 1e-6, `patch of level ${p.L} at ${p.dn} is under its reach`);
      if (p.L > 0) assert.equal(p.rp, 2 * T.reachM(Rm, p.L, V.focal, S.tau), 'its geomorph ends at its parent\'s reach');
    }
  }
});

test('neighbors differ by one level at most, so the geomorph and the skirt are enough', () => {
  const Rm = 3390e3, E = 5e3, eye = v3.mul(v3.norm([0.2, 0.9, -0.3]), Rm + 800), f = v3.mul(v3.norm([0.2, 0.9, -0.3]), -1), r = v3.norm(v3.cross(f, [0, 0, 1])), u = v3.cross(r, f);
  const S = T.selectPatches({ Rm, E, eye, f, r, u, focal: 300, W: 320, H: 180, heightM: () => 0, tag: 'nb' });
  // two patches touch where they share a point of the cube's surface: compare corner points
  const corners = (p) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => faceDir(p.f, T.latU((p.ix + a) * N, p.L), T.latU((p.iy + b) * N, p.L)).map((x) => Math.round(x * 1e9)).join(','));
  const by = new Map();
  for (const p of S.list) for (const c of corners(p)) { if (!by.has(c)) by.set(c, []); by.get(c).push(p.L); }
  let worst = 0;
  for (const ls of by.values()) worst = Math.max(worst, Math.max(...ls) - Math.min(...ls));
  assert.ok(worst <= 1, `levels at a shared corner differ by ${worst}`);
});

test('the geomorph: none inside a patch\'s own reach, complete at its parent\'s', () => {
  const rp = 1000;
  assert.equal(T.morphWeight(0, rp), 0);
  assert.equal(T.morphWeight(rp / 2, rp), 0, 'a child fully morphed IS the parent; at its own reach (rp / 2) it has not started');
  assert.equal(T.morphWeight(T.MORPH0 * rp, rp), 0);
  assert.equal(T.morphWeight(rp, rp), 1);
  assert.equal(T.morphWeight(5 * rp, rp), 1);
  let prev = 0;
  for (let k = 0; k <= 100; k++) { const w = T.morphWeight((k / 100) * 1.5 * rp, rp); assert.ok(w >= prev); prev = w; }
  assert.ok(TERRAIN_VS.includes('clamp((dist / t2.w - MORPH0) / (1.0 - MORPH0), 0.0, 1.0)'), 'the shader uses the same weight');
  assert.equal(T.morphWeight(1, 1e30), 0, 'a level 0 patch has no parent');
});

test('a patch\'s vertices are the world\'s, in float64, and neighbors agree on their edge', () => {
  const Rm = 6371e3;
  for (const [f, L, ix, iy] of [[0, 3, 2, 5], [4, 12, 1000, 3000], [2, 17, 77777, 99999]]) {
    const o = T.patchOffsets(Rm, f, L, ix, iy);
    const mid = (16 + 1) * T.NS + (16 + 1);
    assert.deepEqual([o.data[mid * 4], o.data[mid * 4 + 1], o.data[mid * 4 + 2]], [0, 0, 0], 'the middle sample is the middle');
    // every offset is Rm * direction less the middle, to float32's rounding of the offset (a part in 1e7 of the patch's own size)
    const size = (Rm * Math.PI) / 2 / 2 ** L;
    for (const [ti, tj] of [[0, 0], [34, 0], [34, 34], [5, 20]]) {
      const d = faceDir(f, T.latU(ix * N + ti - 1, L), T.latU(iy * N + tj - 1, L)), k = (tj * T.NS + ti) * 4;
      for (let z = 0; z < 3; z++) assert.ok(Math.abs(o.data[k + z] - (d[z] * Rm - o.c[z])) <= size * 1e-6 + 1e-9, `level ${L}`);
    }
  }
  // two neighbors at one level: the points on their shared edge are the same points (a patch's last column is the next one's first)
  const a = T.patchOffsets(Rm, 0, 8, 100, 50), b = T.patchOffsets(Rm, 0, 8, 101, 50);
  for (let j = 0; j < T.NS; j++) {
    const pa = [0, 1, 2].map((z) => a.data[(j * T.NS + N + 1) * 4 + z] + a.c[z]), pb = [0, 1, 2].map((z) => b.data[(j * T.NS + 1) * 4 + z] + b.c[z]);
    assert.ok(Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) < 1e-2, `the edge point ${j}`);
  }
  // the noise lattice cell of a middle: its cell and the offset in it put back the middle
  const o = T.patchOffsets(Rm, 1, 14, 5000, 7000);
  for (let z = 0; z < 3; z++) assert.ok(o.off[z] >= 0 && o.off[z] < 1024 && Math.abs(o.K[z] * 1024 + o.off[z] - (((o.c[z] % 4194304) + 4194304) % 4194304)) < 1e-6, 'the cell and the offset in it put the middle back (mod 4096 cells)');
});

test('a patch is never finer than the float32 direction holds, and the reach grows with the picture\'s focal length', () => {
  assert.equal(T.maxLevel(6371e3), 18);
  assert.ok(T.maxLevel(3390e3) <= 18 && T.maxLevel(1e5) >= 1);
  const r1 = T.reachM(6371e3, 10, 300), r3 = T.reachM(6371e3, 10, 900);
  assert.ok(r3 >= r1, 'at 3x the render scale a patch splits farther out: the error is in pixels of the picture drawn');
  assert.equal(T.reachM(6371e3, 20, 100), T.EDGE_K * T.edgeM(6371e3, 20), 'the floor that keeps neighbors within a level');
});

test('the height function the card runs (its JS twin, which reads only what the card is sent) is relief()', () => {
  const worlds = [['mars (craters, no plates)', S1.byId.mars], ['luna', S1.byId.luna], ['tamsin (plates, islands, rivers, a sea)', S2.byId.pw], ['a dry plate world', S2.byId.p0], ['an icy plate world', S2.byId.p4m1]];
  for (const [name, body] of worlds) {
    const dirs = randDirs(150, name.length);
    const js = dirs.map((d) => relief(body, d)); // (first: it makes a plate world's drainage, which the card's tables then hold)
    const P = T.terrainParamsOf(body);
    assert.ok(P, name);
    if (P.plates) assert.ok(facesBuilt(peekTerrain(body.b, body.texSeed)), 'the six faces are made for the card');
    let worst = 0;
    dirs.forEach((d, i) => { worst = Math.max(worst, Math.abs(terrainAtRef(P, d).hKm - js[i])); });
    assert.ok(worst < 1e-9, `${name}: worst ${worst} km`);
  }
  const P2 = T.terrainParamsOf(S2.byId.pw);
  assert.equal(P2.seas, 2); assert.ok(P2.isl.length > 0 && P2.rivOn === 1 && P2.grid.length === 6 * T.PLATE_M * T.PLATE_M * T.PLATE_CH);
  assert.equal(T.terrainParamsOf(S2.byId.pw), P2, 'kept with the body');
});

test('a map world\'s sea (Earth): the card\'s mask agrees with relief() but at a map texel of its coast', () => {
  const body = S1.byId.earth, P = T.terrainParamsOf(body);
  assert.equal(P.seas, 1); assert.equal(P.plates, false);
  const dirs = randDirs(400, 3);
  let off = 0, dryBad = 0;
  for (const d of dirs) {
    const js = relief(body, d), r = terrainAtRef(P, d);
    if ((js === 0) !== (r.hKm === 0)) off++;
    else if (Math.abs(js - r.hKm) > 1e-9) dryBad++;
  }
  assert.equal(dryBad, 0, 'where both say land (or both sea), the height is relief()\'s');
  assert.ok(off / dirs.length < 0.04, `${off} of ${dirs.length} points are in the half texel at a coast where the mask and the nearest texel differ`);
});

test('the shaders are made from the module\'s numbers, and the height pass reads the plates the way terrain.js lays them', () => {
  assert.equal(T.PLATE_M, 72);
  assert.ok(HEIGHT_LIB.includes('0.075') && HEIGHT_LIB.includes('72') && HEIGHT_LIB.includes('* 64.0') && HEIGHT_LIB.includes('- 0.5 + 4.0'), 'the cube map: 64 cells, a pad of 4 each side, the seam blend');
  assert.ok(TERRAIN_VS.includes(`#define NS ${T.NS}`) && TERRAIN_VS.includes(`#define GN ${N}`) && TERRAIN_VS.includes(`#define INST_TEXELS ${T.INST_TEXELS}`));
  assert.equal(T.PATCH_VERTS, (T.NS - 1) * (T.NS - 1) * 6);
  for (const src of [HEIGHT_VS, HEIGHT_FS, TERRAIN_VS, TERRAIN_FS]) { assert.ok(src.startsWith('#version 300 es')); assert.ok(!/\$\{|undefined|NaN/.test(src)); }
  assert.ok(TERRAIN_FS.includes('/*Z_GLSL*/') && TERRAIN_FS.includes('zDecode(texelFetch(uBaseZ'), 'depth is the frame\'s own encoding');
  assert.ok(!/readPixels/.test(TERRAIN_FS + TERRAIN_VS + HEIGHT_FS));
  // the instance record's layout (packInstance) is what the vertex shader reads
  const out = new Float32Array(T.INST_TEXELS * 4 * 2), off = T.patchOffsets(6371e3, 3, 5, 7, 9);
  T.packInstance({ f: 3, L: 5, ix: 7, iy: 9, rp: 1234 }, 11, off, [1, 2, 3], 0.5, out, 1);
  const o = T.INST_TEXELS * 4;
  assert.deepEqual([...out.slice(o, o + 4)], [11, 3, 5, 2 ** (1 - 5 - 5)]);
  assert.deepEqual([...out.slice(o + 4, o + 6)], [7 * N, 9 * N]);
  assert.equal(out[o + 11], 1234); assert.equal(out[o + 19], 0.5);
  assert.equal(out[o + 8], Math.fround(off.c[0] - 1));
});

test('the surface fades in over the ball by altitude, and the flag is the page address\'s', () => {
  assert.equal(T.coverAt(100), 1); assert.equal(T.coverAt(T.FULL_KM), 1); assert.equal(T.coverAt(T.NONE_KM), 0); assert.equal(T.coverAt(1e6), 0);
  let prev = 1;
  for (let a = 0; a <= 2000; a += 50) { const c = T.coverAt(a); assert.ok(c <= prev + 1e-12); prev = c; }
  assert.equal(T.coverAt(1e6, true), 1, '?terrainfar=1 holds it');
  assert.ok(T.terrainWanted('?terrain=unified') && T.terrainWanted('?a=1&terrain=unified&b=2'));
  assert.ok(!T.terrainWanted('') && !T.terrainWanted('?terrain=old') && !T.terrainWanted('?terrain=unifiedx'));
  assert.ok(T.terrainFarWanted('?terrainfar=1') && !T.terrainFarWanted('?terrain=unified'));
  assert.ok(T.terrainBody(S1.byId.earth) && T.terrainBody(S1.byId.mars) && !T.terrainBody(S1.byId.jupiter) && !T.terrainBody(S1.byId.star) && !T.terrainBody(S2.byId.p1));
});

test('with the flag off nothing is changed: the processor\'s ground() and the card\'s order are as they were', () => {
  const sp = new SpaceRenderer(), gr = new GraphicsRenderer();
  assert.equal(sp.unifiedGround(), false);
  assert.equal(gr.unifiedGround({ body: S1.byId.earth }, {}, null), false, 'no terr this frame');
  gr.terr = null;
  assert.equal(gr.terrainPick({ post: { gpu: true, ground: true }, scene: S1, cam: { p: [1e9, 0, 0] } }), null, 'no ?terrain=unified in this address');
});

test('the descents of the bench (outside the tour) are logarithmic and the tour is as it was', () => {
  assert.deepEqual(EXTRA_SCENES.map((s) => s.id), ['terrain-descent-seas', 'terrain-descent-dry']);
  assert.ok(!BENCH_SCENES.some((s) => EXTRA_SCENES.includes(s)));
  for (const s of EXTRA_SCENES) {
    assert.ok(Math.abs(altitudeKm(s, 0) - 4000) < 1e-6 && Math.abs(altitudeKm(s, 1) - 0.03) < 1e-9);
    assert.ok(altitudeKm(s, 0.25) < altitudeKm(s, 0.1));
  }
  assert.ok(Math.abs(altitudeKm(BENCH_SCENES[2], 0) - 30) < 1e-9, 'cloud-descent is as it was');
});
