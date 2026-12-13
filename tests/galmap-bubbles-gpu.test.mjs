// The galaxy map's faction bubbles on the graphics card (src/render/gpu/bubbles-*.js, stage 1 of the map's GPU port), as far
// as Node can see them: the data the shader reads (spheres, neighbor lists, walls, the screen's tile bins, the factions)
// packed from the processor's scene and read back whole, the shader's own text, the frame numbers (the clouds' coordinates
// wrapped), and the map's choice between the card and the processor (panels.js drawBubbles) with a stand-in for the card.
// The card itself is tried in a browser (tools/galmap-gpu-bubbles.mjs, dev/gpu-parity.html).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, hitsAt, bubbleCloud, SCALE0, SCALE1, DRIFT, CLOUD_OFF1, WHITE_MIX, WALL_WHITE } from '../src/render/bubbles3d.js';
import { VOL, BUBBLE_STEPS } from '../src/render/bubbletex.js';
import { packScene, unpackSphere, unpackWall, unpackTile, texel, frameUniforms, TEXW, TILE, MAX_LAYERS, GPU_MAX } from '../src/render/gpu/bubbles-pack.js';
import { BUBBLES_FS, BUBBLES_VS } from '../src/render/gpu/bubbles-glsl.js';
import { SAMPLERS, renderBubblesGpu, setGpuBubblesForTest, resetGpuBubbles } from '../src/render/gpu/bubbles-gl.js';
import { mapGl, mapGlSized, mapGlGeneration, mapGlMade } from '../src/render/gpu/mapgl.js';
import { drawBubbles, bubblePath, bubbleStats, setMapGpu } from '../src/flight/panels.js';
setMapGpu(true); // (the map's card is opt-in in the game, panels.js MAP_GPU: these tests are of the card path)
import { live as gfxLive } from '../src/render/graphics.js';
import { setBubbleSmooth } from '../src/render/bubbles3d.js'; setBubbleSmooth(0); // (these tests are of the hard union: the smooth blend, on by default, has its own file, galmap-bubbles-smooth.test.mjs)

const W = 320, H = 180, size = { w: W, h: H }, view = { x0: 0, y0: 18, x1: 260, y1: 162 };
const AMBER = [255, 205, 110], BLUE = [120, 200, 255], PURPLE = [200, 150, 255], COLS = [AMBER, BLUE, PURPLE];
const sub = (a, b) => a.map((v, i) => v - b[i]), norm = (a) => Math.hypot(...a);
function camAt(C, at, up = [0, 0, 1]) {
  const d = sub(at, C), l = norm(d), f = d.map((v) => v / l);
  let r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const rl = norm(r); r = r.map((v) => v / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { C, f, r, u, cx: 160, cy: 90, foc: 184 };
}
// blue, amber and purple in contact (walls, a three-way), a same-faction pair (a union), and a far one
const SPHERES = [
  { pos: [0, 0, 0], r: 4.5, fi: 1 }, { pos: [6, 0, 0.5], r: 4, fi: 0 }, { pos: [3, 5, -0.5], r: 3.2, fi: 2 },
  { pos: [-5, -4, 1], r: 3, fi: 1 }, { pos: [-8, -4, 1], r: 2.5, fi: 1 }, { pos: [14, 3, 2], r: 3, fi: 0 },
];
const cam = camAt([4, -26, 12], [2, 0, 0]);
const scene = (o = {}) => buildScene(SPHERES, COLS, cam, size, view, { cell: TILE, ...o });

test('the scene bins to the card\'s tile (opts.cell) and the processor\'s default cell is unchanged', () => {
  const a = scene(), b = buildScene(SPHERES, COLS, cam, size, view);
  assert.equal(a.cell, TILE);
  assert.equal(b.cell, 12);
  assert.equal(a.gw, Math.ceil((view.x1 - view.x0) / TILE));
  assert.equal(a.gh, Math.ceil((view.y1 - view.y0) / TILE));
  assert.deepEqual([a.n, a.nw], [b.n, b.nw], 'the same spheres and walls whatever the cell');
});

test('packScene: every sphere, its neighbors, its faction and every wall read back as the scene has them', () => {
  const sc = scene(), P = packScene(sc);
  assert.ok(sc.n >= 5 && sc.nw >= 3, `${sc.n} spheres, ${sc.nw} walls`);
  assert.equal(P.n, sc.n); assert.equal(P.nw, sc.nw);
  for (let i = 0; i < sc.n; i++) {
    const s = unpackSphere(P, i);
    assert.deepEqual(s.m, [Math.fround(sc.mx[i]), Math.fround(sc.my[i]), Math.fround(sc.mz[i])]);
    assert.equal(s.rr, Math.fround(sc.rr2[i]));
    assert.equal(s.fi, sc.fi[i]);
    assert.deepEqual(s.nb, Array.from(sc.nb.subarray(sc.nbS[i], sc.nbS[i + 1])), 'its neighbors, in the scene\'s order');
  }
  for (let q = 0; q < sc.nw; q++) {
    const w = unpackWall(P, q);
    assert.deepEqual([w.i, w.j], [sc.wi[q], sc.wj[q]]);
    assert.deepEqual(w.n, [Math.fround(sc.wnx[q]), Math.fround(sc.wny[q]), Math.fround(sc.wnz[q])]);
    assert.equal(w.k, Math.fround(sc.wk[q])); assert.equal(w.pm, Math.fround(sc.wpm[q]));
    // the packed normal's components along the camera are the scene's (what the processor's trace multiplies by the ray)
    assert.ok(Math.abs(w.n[0] * cam.f[0] + w.n[1] * cam.f[1] + w.n[2] * cam.f[2] - sc.wnf[q]) < 1e-4);
  }
  assert.deepEqual(Array.from(P.facs.data.subarray(0, 12)), [...AMBER, 0, ...BLUE, 0, ...PURPLE, 0], 'the factions\' colors, a texel each');
  // layout: TEXW wide, rows enough, every index exact in float32
  for (const T of [P.spheres, P.walls, P.idx]) { assert.equal(T.w, TEXW); assert.equal(T.data.length, T.w * T.h * T.ch); }
  assert.ok(P.spheres.w * P.spheres.h >= 2 * sc.n && P.walls.w * P.walls.h >= 2 * sc.nw);
  assert.ok(P.idx.data.every((v) => Number.isInteger(v) && v >= 0 && v < 1 << 24));
});

test('packScene: the tiles list what the processor\'s cells hold, and every kept hit is in its tile\'s list', () => {
  const sc = scene(), P = packScene(sc);
  assert.deepEqual([P.gw, P.gh, P.tile], [sc.gw, sc.gh, TILE]);
  assert.equal(P.tiles.data.length, sc.gw * sc.gh * 4);
  for (let c = 0; c < sc.gw * sc.gh; c++) {
    const t = unpackTile(P, c % sc.gw, (c / sc.gw) | 0);
    assert.deepEqual(t.spheres, Array.from(sc.sList.subarray(sc.sStart[c], sc.sStart[c + 1])));
    assert.deepEqual(t.walls, Array.from(sc.wList.subarray(sc.wStart[c], sc.wStart[c + 1])));
  }
  // hitsAt reports sphere and wall hits as the input's indices; the scene's own order here is the input's (nothing culled)
  assert.equal(sc.n, SPHERES.length);
  let shells = 0, walls = 0;
  for (let y = view.y0; y < view.y1; y += 3) for (let x = view.x0; x < view.x1; x += 3) {
    const t = unpackTile(P, Math.floor((x - view.x0) / TILE), Math.floor((y - view.y0) / TILE));
    for (const h of hitsAt(sc, x, y)) {
      if (h.kind === 'shell') { shells++; assert.ok(t.spheres.includes(h.sphere), `a shell hit of sphere ${h.sphere} at ${x},${y} is in its tile`); }
      else { walls++; const q = Array.from({ length: sc.nw }, (_, k) => k).find((k) => sc.orig[sc.wi[k]] === h.sphere[0] && sc.orig[sc.wj[k]] === h.sphere[1]); assert.ok(t.walls.includes(q), `a wall hit at ${x},${y}`); }
    }
  }
  assert.ok(shells > 500 && walls > 20, `${shells} shell hits, ${walls} wall hits seen`);
});

test('packScene: an empty scene and a view of no bubbles pack to textures of a valid size', () => {
  const sc = buildScene([], COLS, cam, size, view, { cell: TILE }), P = packScene(sc);
  assert.equal(P.n, 0);
  for (const T of [P.spheres, P.walls, P.idx]) assert.ok(T.w >= 1 && T.h >= 1 && T.data.length === T.w * T.h * T.ch);
  assert.ok(P.tiles.data.every((v) => v === 0));
});

test('frameUniforms: the cloud\'s voxel coordinates at the eye, wrapped, give the processor\'s at any hit', () => {
  const sc = scene(), t = 7.3, U = frameUniforms(sc, t), C = cam.C, d = [cam.f[0] + 0.3 * cam.r[0] - 0.2 * cam.u[0], cam.f[1] + 0.3 * cam.r[1] - 0.2 * cam.u[1], cam.f[2] + 0.3 * cam.r[2] - 0.2 * cam.u[2]];
  const mod = (v) => ((v % VOL) + VOL) % VOL;
  for (const depth of [0.5, 9, 31.7]) {
    const p = C.map((c, k) => c + depth * d[k]);
    for (let k = 0; k < 3; k++) {
      const cpu0 = p[k] * SCALE0 + t * DRIFT[0][k], gpu0 = U.cl0[k] + depth * d[k] * SCALE0;
      const cpu1 = p[k] * SCALE1 + CLOUD_OFF1[k] + t * DRIFT[1][k], gpu1 = U.cl1[k] + depth * d[k] * SCALE1;
      assert.ok(Math.abs(mod(cpu0) - mod(gpu0)) < 1e-9 || Math.abs(Math.abs(mod(cpu0) - mod(gpu0)) - VOL) < 1e-9, `layer 0 axis ${k}`);
      assert.ok(Math.abs(mod(cpu1) - mod(gpu1)) < 1e-9 || Math.abs(Math.abs(mod(cpu1) - mod(gpu1)) - VOL) < 1e-9, `layer 1 axis ${k}`);
    }
  }
  assert.ok(U.cl0.every((v) => v >= 0 && v < VOL) && U.cl1.every((v) => v >= 0 && v < VOL), 'small numbers only: the card never sees a far one');
  assert.deepEqual([U.size, U.view, U.foc, U.c], [[W, H], [view.x0, view.y0, view.x1, view.y1], 184, [160, 90]]);
  assert.ok(Number.isFinite(bubbleCloud([1, 2, 3], t)), 'and the cloud itself is still the processor\'s');
});

test('the shader solves a sphere\'s hit as the processor does (the closest approach form is the same numbers)', () => {
  // the shader: t0 = b / a, h2 = r^2 - |m - t0 d|^2, t = t0 -+ sqrt(h2 / a), v = h2 / r^2; the processor: disc = b^2 - a c, t = (b -+ sqrt disc) / a, v = disc / (r^2 a)
  let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let n = 0; n < 200; n++) {
    const m = [rnd() * 60 - 30, rnd() * 60 - 30, rnd() * 60 + 5], r = 1 + rnd() * 5, sx = rnd() - 0.5, sy = rnd() - 0.5, d = [1 + sx * 0.2, sx, sy], a = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const b = m[0] * d[0] + m[1] * d[1] + m[2] * d[2], cc = m[0] ** 2 + m[1] ** 2 + m[2] ** 2 - r * r, disc = b * b - a * cc;
    const t0 = b / a, q = m.map((v, k) => v - t0 * d[k]), h2 = r * r - (q[0] ** 2 + q[1] ** 2 + q[2] ** 2);
    assert.equal(disc > 0, h2 > 0, 'hit or miss');
    if (disc <= 0) continue;
    const s = Math.sqrt(h2 / a);
    assert.ok(Math.abs(t0 - s - (b - Math.sqrt(disc)) / a) < 1e-9 && Math.abs(t0 + s - (b + Math.sqrt(disc)) / a) < 1e-9);
    assert.ok(Math.abs(h2 / (r * r) - disc / (r * r * a)) < 1e-9);
  }
});

test('the shader\'s source: version, precision, the samplers, the constants it shares with the processor', () => {
  for (const src of [BUBBLES_VS, BUBBLES_FS]) assert.ok(src.startsWith('#version 300 es\n'), 'version first');
  for (const p of ['float', 'int', 'sampler2D', 'sampler3D']) assert.match(BUBBLES_FS, new RegExp(`^precision highp ${p};$`, 'm'), p);
  assert.doesNotMatch(BUBBLES_FS, /\bdiscard\b/);
  const samplers = [...BUBBLES_FS.matchAll(/^uniform\s+(sampler\w+)\s+(\w+);/gm)].map((m) => m[2]).sort();
  assert.deepEqual(samplers, Object.keys(SAMPLERS).sort(), 'every sampler has its unit, and no more');
  assert.equal(new Set(Object.values(SAMPLERS)).size, Object.keys(SAMPLERS).length, 'one unit each');
  assert.match(BUBBLES_FS, /uniform sampler3D uVol;/);
  const consts = Object.fromEntries([...BUBBLES_FS.matchAll(/const (?:int|float) (\w+) = ([\d.]+);/g)].map((m) => [m[1], +m[2]]));
  assert.deepEqual([consts.MAXL, consts.STEPS, consts.VOLN, consts.SCALE0, consts.SCALE1, consts.WALL_WHITE, consts.TEXW_MASK], [MAX_LAYERS, BUBBLE_STEPS, VOL, SCALE0, SCALE1, WALL_WHITE, TEXW - 1]);
  assert.equal(2 ** consts.TEXW_BITS, TEXW);
  // (the whites are a vec4 now, picked by a function: an array indexed by a variable is an indexable temp on Direct3D 11)
  assert.deepEqual(BUBBLES_FS.match(/WHITE_MIX = vec4\(([^)]*)\)/)[1].split(',').map(Number), WHITE_MIX);
  // the processor's rules, spelled the same
  assert.match(BUBBLES_FS, /clamp\(0\.03 \+ 0\.03 \* n \+ wisp \* \(0\.1 \+ 0\.1 \* s\) \+ 0\.42 \* glow, 0\.02, 0\.8\)/, 'shellAlpha');
  assert.match(BUBBLES_FS, /clamp\(0\.17 \+ 0\.08 \* n \+ wisp \* 0\.1 \+ 0\.3 \* g \* g \* g, 0\.02, 0\.7\)/, 'wallAlpha');
  assert.match(BUBBLES_FS, /if \(T < 0\.03\) break;/);
  assert.match(BUBBLES_FS, /textureLod\(uVol/, 'the cloud, trilinear from the 3D texture');
  assert.match(BUBBLES_FS, /out vec4 outColor;/);
  assert.equal([...BUBBLES_FS.matchAll(/texture\(/g)].length, 0, 'no implicit-derivative lookups inside loops');
  // every uniform the GL side sets exists in the shader
  // (uLow and uStep replace uH: the picture's texture is the window over the ray step)
  for (const u of ['uF', 'uR', 'uU', 'uC', 'uFoc', 'uView', 'uLow', 'uStep', 'uTilePx', 'uCl0', 'uCl1']) assert.match(BUBBLES_FS, new RegExp(`\\b${u}\\b`), u);
  assert.equal(MAX_LAYERS, 16);
  assert.ok(GPU_MAX > 500, 'far past the processor\'s 500');
});

test('mapgl: with no WebGL2 (Node) there is no card, and nothing runs as it loads', () => {
  assert.equal(mapGlMade(), false, 'not made before it is asked for');
  assert.equal(mapGl(), null);
  assert.equal(mapGlSized(320, 180), null);
  assert.equal(mapGlGeneration(), 0);
  assert.equal(renderBubblesGpu(SPHERES, COLS, cam, size, view, 0), null, 'no card: the caller draws on the processor');
});

// ── the map's choice between the card and the processor ──
test('bubblePath: GPU only where the RENDERER row (the app\'s gpuDecide) chose it; opts.gpu overrides', () => {
  assert.equal(bubblePath({ path: 'gpu' }), 'gpu');
  assert.equal(bubblePath({ path: 'software', reason: 'no-webgl2' }), 'cpu');
  assert.equal(bubblePath({ path: 'software', reason: 'setting' }), 'cpu');
  assert.equal(bubblePath(undefined), 'cpu');
  assert.equal(bubblePath({ path: 'software' }, { gpu: true }), 'gpu');
  assert.equal(bubblePath({ path: 'gpu' }, { gpu: false }), 'cpu');
});

/** A stand-in 2D context and canvas for the map's drawing (Node has none): what was drawn into it. */
function fakeDom() {
  const made = [];
  globalThis.document = { createElement: () => { const c = { width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() { c.puts = (c.puts || 0) + 1; } }) }; made.push(c); return c; } };
  return made;
}
test('drawBubbles: the card where it is chosen, the processor where it is not, and back to the processor when the card cannot draw', () => {
  const made = fakeDom();
  const sph = { spheres: SPHERES, facs: ['lantern', 'meridian', 'cobalt'] }, drawn = [], ctx = { drawImage: (c) => drawn.push(c) };
  const asked = [], stand = { canvas: { name: 'the card\'s canvas' }, fail: false, render(spheres, cols, c, sz, vw, t, opts) { asked.push({ n: spheres.length, cols: cols.length, size: sz, view: vw, t, max: opts.max }); return this.fail ? null : { canvas: this.canvas, n: spheres.length, walls: 3 }; } };
  setGpuBubblesForTest(stand);
  try {
    // RENDERER on SOFTWARE: the processor's picture (the canvas drawImage'd is the one drawBubbles made), the card not asked
    gfxLive.renderer = { path: 'software', reason: 'setting', softwareGpu: false, gpu: '' };
    drawBubbles(ctx, sph, cam, W, H, 1, view);
    assert.equal(asked.length, 0, 'the card is not asked');
    assert.equal(drawn.length, 1); assert.notEqual(drawn[0], stand.canvas); assert.equal(bubbleStats.gpu, false);
    assert.ok(made[0].puts >= 1, 'the processor\'s picture was put on its canvas');
    // RENDERER on GPU and able: the card's canvas is what the map draws
    gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
    drawBubbles(ctx, sph, cam, W, H, 1, view);
    assert.equal(asked.length, 1); assert.equal(drawn.at(-1), stand.canvas); assert.equal(bubbleStats.gpu, true);
    assert.deepEqual([asked[0].size, asked[0].view, asked[0].cols, asked[0].t], [size, view, 3, 1]);
    assert.ok(!asked[0].max || asked[0].max > 500, 'no 500 cap on the card');
    assert.equal(bubbleStats.step, 1); assert.equal(bubbleStats.n, SPHERES.length);
    // nothing changed: the picture is reused, the card not asked again (an idle map costs one drawImage)
    drawBubbles(ctx, sph, cam, W, H, 1.05, view);
    assert.equal(asked.length, 1); assert.equal(drawn.at(-1), stand.canvas);
    // the drift steps (six times a second): asked again
    drawBubbles(ctx, sph, cam, W, H, 1.2, view);
    assert.equal(asked.length, 2);
    // the card can't draw (lost, failed): the processor draws the same frame
    stand.fail = true;
    drawBubbles(ctx, sph, cam, W, H, 2, view);
    assert.equal(asked.length, 3); assert.notEqual(drawn.at(-1), stand.canvas); assert.equal(bubbleStats.gpu, false, 'the processor\'s picture');
    // opts.gpu false wins over the row; opts.max passes through
    stand.fail = false;
    drawBubbles(ctx, sph, cam, W, H, 3, view, { gpu: false });
    assert.equal(asked.length, 3, 'forced to the processor: the card is not asked');
    drawBubbles(ctx, sph, cam, W, H, 3, view, { max: 9000 });
    assert.equal(asked.at(-1).max, 9000);
    // the real card absent (Node has no WebGL2): GPU chosen, nothing to draw it: the processor's picture, no error
    setGpuBubblesForTest(undefined); resetGpuBubbles();
    const before = drawn.length;
    drawBubbles(ctx, sph, cam, W, H, 4, view);
    assert.equal(drawn.length, before + 1); assert.notEqual(drawn.at(-1), stand.canvas); assert.equal(bubbleStats.gpu, false);
  } finally { setGpuBubblesForTest(undefined); delete globalThis.document; gfxLive.renderer = { path: 'software', reason: 'setting', softwareGpu: false, gpu: '' }; }
});
