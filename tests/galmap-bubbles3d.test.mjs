// The galaxy map's faction bubbles as real 3D volumes (src/render/bubbles3d.js): merging and walls only where the spheres
// really intersect in space, glass shells that show the ones behind them, clouds fixed to the surface, deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildScene, renderScene, renderBubbles, hitsAt, bubbleCloud, nextStep, BUBBLE_MS } from '../src/render/bubbles3d.js';
import { bubbleSpheres, bubbleRadius } from '../src/flight/galview.js';
import { drawBubbles, bubbleStats } from '../src/flight/panels.js';
import { setBubbleSmooth } from '../src/render/bubbles3d.js'; setBubbleSmooth(0); // (these tests are of the hard union: the smooth blend, on by default, has its own file, galmap-bubbles-smooth.test.mjs)

const W = 320, H = 180, size = { w: W, h: H }, view = { x0: 0, y0: 0, x1: W, y1: H };
const AMBER = [255, 205, 110], BLUE = [120, 200, 255], PURPLE = [200, 150, 255], COLS = [AMBER, BLUE, PURPLE];
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), norm = (a) => Math.hypot(...a);
/** A camera at C looking at `at` (z up, as the map's); foc 184 as the map's. */
function camAt(C, at, up = [0, 0, 1]) {
  const d = sub(at, C), l = norm(d), f = d.map((v) => v / l);
  let r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]]; // f x up
  const rl = norm(r); r = r.map((v) => v / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { C, f, r, u, cx: 160, cy: 90, foc: 184 };
}
const sph = (pos, r, fi) => ({ pos, r, fi });
const pow = (s, p) => (p[0] - s.pos[0]) ** 2 + (p[1] - s.pos[1]) ** 2 + (p[2] - s.pos[2]) ** 2 - s.r * s.r;
const scene = (spheres, cam, opts) => buildScene(spheres, COLS, cam, size, view, opts);
const px = (out, x, y) => Array.from(out.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
const render = (spheres, cam, t = 0, step = 1) => { const out = new Uint8ClampedArray(W * H * 4); renderBubbles(spheres, COLS, cam, size, view, t, out, { step }); return out; };
const project = (cam, p) => { const d = sub(p, cam.C), z = dot(d, cam.f); return { x: cam.cx + (cam.foc * dot(d, cam.r)) / z, y: cam.cy - (cam.foc * dot(d, cam.u)) / z, z }; };

test('one faction: overlapping spheres are one union, no wall and no seam inside, only the outer boundary is a shell', () => {
  const S = [sph([0, 0, 0], 4, 0), sph([5, 0, 0], 4, 0)], sc = scene(S, camAt([2.5, -30, 0], [2.5, 0, 0]));
  assert.equal(sc.nw, 0, 'no wall between a faction and itself');
  // a ray through the lens of the two (offset from the circle where the surfaces cross): the union's front and back, two layers, not four
  for (const dx of [0.4, 1.0, 2.0, 3.0, 4.0]) {
    const c = project(sc.cam, [2.5 + dx, 0, 0]), h = hitsAt(sc, Math.floor(c.x), Math.floor(c.y));
    assert.equal(h.length, 2, `dx ${dx}: ${h.map((e) => e.kind).join()}`);
    assert.ok(h.every((e) => e.kind === 'shell'));
  }
  // everywhere in the picture: every kept hit is on the union's boundary, inside no other sphere
  let n = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) for (const e of hitsAt(sc, x, y)) {
    n++; assert.equal(e.kind, 'shell');
    const i = e.sphere; assert.ok(Math.abs(pow(S[i], e.p)) < 1e-6, 'on its sphere'); assert.ok(pow(S[1 - i], e.p) >= -1e-9, 'outside the other: no interior surface');
  }
  assert.ok(n > 1000);
  // the picture: across the join the alpha is a continuous shell, no ridge where the two circles cross
  const out = render(S, sc.cam), row = (x) => out[(90 * W + x) * 4 + 3], j = project(sc.cam, [2.5, 0, 0]).x | 0;
  const near = Math.max(row(j - 1), row(j), row(j + 1)), around = (row(j - 12) + row(j + 12)) / 2;
  assert.ok(near <= around * 1.5 + 8, `join ${near} vs ${around}`);
});

test('different factions that do not touch in 3D but overlap on screen: both seen, no wall, the back one through the front one', () => {
  const A = sph([0, 0, 0], 3, 0), B = sph([0.6, 20, 0.4], 3, 1), cam = camAt([0, -30, 0], [0, 0, 0]);
  assert.ok(norm(sub(B.pos, A.pos)) > A.r + B.r, 'apart in space');
  const sc = scene([A, B], cam);
  assert.equal(sc.nw, 0);
  assert.equal(sc.nb.length, 0, 'neither is the other\'s neighbor');
  const h = hitsAt(sc, 160, 90);
  assert.deepEqual(h.map((e) => [e.kind, e.sphere]), [['shell', 0], ['shell', 0], ['shell', 1], ['shell', 1]], 'A front and back, then B front and back');
  assert.ok(h[0].t < h[1].t && h[1].t < h[2].t && h[2].t < h[3].t);
  // pixels of the image: the pair's alpha is what the two layers' alphas make together, and the back one tints the front one
  const both = render([A, B], cam), onlyA = render([A], cam), onlyB = render([B], cam);
  let tested = 0, tinted = 0;
  for (let y = 70; y < 110; y += 3) for (let x = 140; x < 180; x += 3) {
    const a = px(onlyA, x, y), b = px(onlyB, x, y), ab = px(both, x, y);
    if (!a[3] || !b[3]) continue;
    tested++;
    const want = 1 - (1 - a[3] / 255) * (1 - b[3] / 255);
    assert.ok(Math.abs(ab[3] / 255 - want) <= 0.06, `${x},${y}: ${ab[3] / 255} vs ${want}`);
    assert.ok(ab[3] >= Math.max(a[3], b[3]), 'never less than either');
    if (ab[2] > a[2] + 3) tinted++; // (B is blue, A amber: the blue shows through)
  }
  assert.ok(tested > 20 && tinted > tested * 0.5, `${tested} overlapped pixels, ${tinted} tinted by the one behind`);
  // and not eclipsed: B's own pixels outside A's disc are drawn too
  const c = project(cam, B.pos), edge = px(both, Math.round(c.x + 3.2 * 184 / c.z), Math.round(c.y));
  assert.ok(edge[3] > 0, 'B shows beyond A');
});

test('two factions whose spheres intersect in 3D: a wall on the radical plane, clipped to the lens', () => {
  const A = sph([0, 0, 0], 4, 0), B = sph([5, 0, 0], 4, 1), C = [-10, -25, 0];
  // the plane is x = 2.5 (equal radii); a ray through the lens crosses it between the two shells
  let sc = scene([A, B], camAt(C, [2.5, 0, 0]));
  assert.equal(sc.nw, 1);
  const h = hitsAt(sc, 160, 90);
  assert.deepEqual(h.map((e) => e.kind), ['shell', 'wall', 'shell']);
  assert.deepEqual(h.map((e) => e.sphere), [0, [0, 1], 1], 'A\'s side, the wall, B\'s side');
  assert.ok(Math.abs(h[1].p[0] - 2.5) < 1e-9 && Math.abs(pow(A, h[1].p) - pow(B, h[1].p)) < 1e-9, 'on the radical plane');
  assert.ok(pow(A, h[1].p) < 0, 'inside the lens');
  // a ray crossing the plane outside the lens meets no wall (the lens's circle has radius sqrt(16 - 6.25) = 3.12)
  sc = scene([A, B], camAt(C, [2.5, 3.6, 0]));
  assert.ok(hitsAt(sc, 160, 90).every((e) => e.kind === 'shell'));
  // unequal radii: the plane moves toward the smaller sphere, x = (d^2 + rA^2 - rB^2) / 2d = (25 + 36 - 9) / 10 = 5.2
  const big = sph([0, 0, 0], 6, 0), small = sph([5, 0, 0], 3, 1);
  sc = scene([big, small], camAt(C, [5.2, 0, 0]));
  const w = hitsAt(sc, 160, 90).find((e) => e.kind === 'wall');
  assert.ok(w && Math.abs(w.p[0] - 5.2) < 1e-9, 'nearer the smaller bubble, past the middle');
  // the wall is drawn: more opaque in the lens than the same pair apart would be
  const near = render([A, B], camAt(C, [2.5, 0, 0])), apart = render([A, sph([9, 0, 0], 4, 1)], camAt(C, [2.5, 0, 0]));
  assert.ok(near[(90 * W + 160) * 4 + 3] > apart[(90 * W + 160) * 4 + 3], 'lit wall adds to the glass');
});

test('three factions meeting: walls on all three radical planes, each only where its two cells are the nearest', () => {
  const S = [sph([0, 0, 0], 4, 0), sph([5, 0, 0], 4, 1), sph([2.5, 4.33, 0], 4, 2)], top = camAt([-9, -20, 20], [2.5, 1.44, 0]); // (from above and aside: straight down, the vertical walls would be edge-on)
  const sc = scene(S, top);
  assert.equal(sc.nw, 3);
  const seen = new Set();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const e of hitsAt(sc, x, y)) {
    if (e.kind !== 'wall') continue;
    const [i, j] = e.sphere, pi = pow(S[i], e.p), pj = pow(S[j], e.p);
    seen.add(`${i}-${j}`);
    assert.ok(Math.abs(pi - pj) < 1e-7, 'on the radical plane of its pair');
    assert.ok(pi < 0, 'inside the lens');
    for (let m = 0; m < 3; m++) if (m !== i && m !== j) assert.ok(pow(S[m], e.p) >= pi - 1e-9, 'the third sphere does not claim the point');
  }
  assert.deepEqual([...seen].sort(), ['0-1', '0-2', '1-2']);
});

test('what a ray sees is the diagram along it: shell hits where it enters or leaves the union, walls where the nearest sphere changes faction', () => {
  // a crowd of spheres of three factions, the rays marched finely and compared with the kept hits
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const S = Array.from({ length: 36 }, () => sph([rnd() * 16 - 8, rnd() * 16 - 8, rnd() * 10 - 5], 1.2 + rnd() * 2.6, Math.floor(rnd() * 3)));
  const sc = scene(S, camAt([-5, -34, 12], [0, 0, 0])), cam = sc.cam;
  let bad = 0, rays = 0, walls = 0;
  for (let y = 10; y < H - 10; y += 7) for (let x = 10; x < W - 10; x += 7) {
    const sx = (x + 0.5 - cam.cx) / cam.foc, sy = (y + 0.5 - cam.cy) / cam.foc;
    const d = [0, 1, 2].map((k) => cam.f[k] + sx * cam.r[k] - sy * cam.u[k]);
    const state = (t) => { const p = d.map((v, k) => cam.C[k] + t * v); let best = Infinity, f = -1; for (const s of S) { const q = pow(s, p); if (q < best) { best = q; f = s.fi; } } return best < 0 ? f : -1; };
    const want = []; let last = state(0.3);
    for (let t = 0.3; t < 90; t += 0.004) { const s = state(t); if (s !== last) { want.push({ t, kind: last >= 0 && s >= 0 ? 'wall' : 'shell' }); last = s; } }
    const got = hitsAt(sc, x, y);
    rays++; walls += got.filter((e) => e.kind === 'wall').length;
    const ok = got.length === want.length && got.every((e, i) => e.kind === want[i].kind && Math.abs(e.t - want[i].t) < 0.03);
    if (!ok) bad++;
  }
  assert.ok(walls > 10, `walls met along the rays (${walls})`);
  assert.ok(bad <= rays * 0.01, `${bad} of ${rays} rays differ from the brute-force march`);
});

test('exposure culling changes nothing: the picture with the buried spheres left out is the picture without', () => {
  let seed = 777;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const S = Array.from({ length: 150 }, () => sph([rnd() * 12 - 6, rnd() * 12 - 6, rnd() * 12 - 6], 1.5 + rnd() * 3, Math.floor(rnd() * 3)));
  const cam = camAt([0, -30, 8], [0, 0, 0]), a = new Uint8ClampedArray(W * H * 4), b = new Uint8ClampedArray(W * H * 4);
  const sa = buildScene(S, COLS, cam, size, view, {}), sb = buildScene(S, COLS, cam, size, view, { noCull: true });
  let live = 0; for (let i = 0; i < sa.n; i++) live += sa.live[i];
  assert.ok(live < sa.n, `some spheres are buried (${live} of ${sa.n} live)`);
  renderScene(sa, 1, a); renderScene(sb, 1, b);
  assert.deepEqual(a, b);
});

test('the clouds are fixed to the surface: turn the camera and the pattern turns with the sphere', () => {
  const S = [sph([0, 0, 0], 3, 0)], ang = (a) => [12 * Math.sin(a), -12 * Math.cos(a), 0];
  const s1 = scene(S, camAt(ang(0), [0, 0, 0])), s2 = scene(S, camAt(ang(0.9), [0, 0, 0]));
  const front = (sc, x, y) => hitsAt(sc, x, y)[0];
  const a = [], b = [], c = [];
  for (let k = 0; k < 900; k++) {
    // surface points on the part of the sphere both cameras see: round the direction between them
    const phi = 0.45 - 0.35 + (k % 30) * (0.7 / 29), el = -0.6 + Math.floor(k / 30) * (1.2 / 29), P = [3 * Math.cos(el) * Math.sin(phi), -3 * Math.cos(el) * Math.cos(phi), 3 * Math.sin(el)];
    const p1 = project(s1.cam, P), p2 = project(s2.cam, P);
    const h1 = front(s1, Math.floor(p1.x), Math.floor(p1.y)), h2 = front(s2, Math.floor(p2.x), Math.floor(p2.y));
    if (!h1 || !h2 || norm(sub(h1.p, P)) > 0.15 || norm(sub(h2.p, P)) > 0.15) continue;
    a.push(h1.cloud); b.push(h2.cloud);
    const same = front(s2, Math.floor(p1.x), Math.floor(p1.y)); // (the same screen pixel in the other view: a different place on the sphere)
    c.push(same ? same.cloud : NaN);
  }
  const corr = (u, v) => { const n = u.length, mu = u.reduce((s, x) => s + x, 0) / n, mv = v.reduce((s, x) => s + x, 0) / n; let su = 0, sv = 0, suv = 0; for (let i = 0; i < n; i++) { su += (u[i] - mu) ** 2; sv += (v[i] - mv) ** 2; suv += (u[i] - mu) * (v[i] - mv); } return suv / Math.sqrt(su * sv); };
  assert.ok(a.length > 100, `${a.length} points seen by both`);
  assert.ok(corr(a, b) > 0.95, `the same place keeps its cloud under the other camera (r = ${corr(a, b).toFixed(2)})`);
  const ok = c.map((v, i) => [v, a[i]]).filter(([v]) => !Number.isNaN(v));
  assert.ok(corr(ok.map((p) => p[0]), ok.map((p) => p[1])) < corr(a, b) - 0.3, 'a screen-fixed pattern would be the same at the same pixel; this one is not');
  // the cloud has structure, and it drifts
  assert.ok(Math.max(...a) - Math.min(...a) > 0.12, "the cloud has structure across the patch");
  assert.notEqual(bubbleCloud([1, 2, 3], 0), bubbleCloud([1, 2, 3], 5));
  // and the image uses it: a pixel's alpha is its hits' alphas composited (to the nearest twentieth)
  const out = render(S, s2.cam, 0);
  for (const [x, y] of [[160, 90], [150, 80], [170, 100], [130, 90]]) {
    const hs = hitsAt(s2, x, y, 0); let T = 1; for (const e of hs) T *= 1 - e.alpha;
    assert.ok(Math.abs(out[(y * W + x) * 4 + 3] / 255 - (1 - T)) <= 0.06, `${x},${y}`);
  }
});

test('fresnel: a shell is clear where it faces you and lit at the silhouette; both faces count', () => {
  const S = [sph([0, 0, 0], 4, 0)], sc = scene(S, camAt([0, -30, 0], [0, 0, 0])), out = render(S, sc.cam, 2);
  const mid = out[(90 * W + 160) * 4 + 3], rimX = Math.round(160 + (184 * 4) / Math.sqrt(30 * 30 - 16)), rim = Math.max(...[-2, -1, 0, 1].map((k) => out[(90 * W + rimX + k) * 4 + 3]));
  assert.ok(rim > mid * 2, `rim ${rim} over middle ${mid}`);
  assert.equal(hitsAt(sc, 160, 90).length, 2, 'front and back faces');
});

test('deterministic: the same spheres, camera and time give the same bytes; the time moves the clouds; steps keep the look', () => {
  const S = Array.from({ length: 12 }, (_, i) => sph([Math.sin(i * 2.1) * 6, Math.cos(i * 1.3) * 5, (i % 4) - 1.5], 1.5 + (i % 3), i % 3)), cam = camAt([0, -28, 10], [0, 0, 0]);
  const h = (o) => createHash('sha1').update(o).digest('hex');
  const A = render(S, cam, 1), B = render(S, cam, 1), C = render(S, cam, 4);
  assert.equal(h(A), h(B));
  assert.notEqual(h(A), h(C));
  const half = render(S, cam, 1, 2), third = render(S, cam, 1, 3);
  const cover = (o) => { let n = 0; for (let i = 3; i < o.length; i += 4) if (o[i]) n++; return n; };
  assert.ok(Math.abs(cover(half) - cover(A)) < cover(A) * 0.06 && Math.abs(cover(third) - cover(A)) < cover(A) * 0.1, 'the coarser steps cover the same bubbles');
  for (let i = 3; i < A.length; i += 4) assert.ok(A[i] === 0 || Math.abs(A[i] / 255 * 20 - Math.round(A[i] / 255 * 20)) < 0.51, 'alpha in twentieths');
});

test('the spheres come from the same rule as before: radius from population, nothing for a system with no faction', () => {
  const g = bubbleSpheres([{ pos: [1, 2, 3], faction: 'meridian', pop: 1e6 }, { pos: [4, 5, 6], faction: 'lantern', pop: 0 }, { pos: [0, 0, 0], faction: null, pop: 1e9 }, { pos: [9, 9, 9], faction: 'meridian', pop: 1e9 }]);
  assert.equal(g.spheres.length, 3);
  assert.deepEqual(g.facs, ['meridian', 'lantern']);
  assert.equal(g.spheres[0].r, bubbleRadius(1e6)); assert.equal(g.spheres[1].r, bubbleRadius(0));
  assert.deepEqual(g.spheres.map((s) => s.fi), [0, 1, 0]);
});

test('a crowded map goes to coarser rays, a quiet one back to fine', () => {
  assert.equal(nextStep(1, BUBBLE_MS + 5), 2);
  assert.equal(nextStep(2, BUBBLE_MS + 5), 3);
  assert.equal(nextStep(3, BUBBLE_MS + 50), 3);
  assert.equal(nextStep(2, 1), 1);
  assert.equal(nextStep(2, BUBBLE_MS * 0.5), 2, 'the finer step would cost 4x: over the budget, stay');
  assert.equal(nextStep(3, BUBBLE_MS * 0.3), 2, 'the finer step (2.25x) still fits: go finer');
  assert.equal(nextStep(1, 1), 1);
});

test('drawBubbles (the map\'s): draws the picture, reuses it while camera, bubbles and drift stand still, redraws when any moves', () => {
  const puts = [], draws = [];
  const fakeCtx2d = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), putImageData: (d) => puts.push(d.data.slice()) };
  const had = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx2d }) };
  try {
    const ctx = { drawImage: () => draws.push(1) }, bubbles = bubbleSpheres([{ pos: [0, 0, 0], faction: 'meridian', pop: 1e6 }, { pos: [3, 0, 0], faction: 'lantern', pop: 1e6 }]), cam = camAt([1.5, -25, 4], [1.5, 0, 0]);
    const win = { x0: 0, y0: 18, x1: 212, y1: 162 };
    drawBubbles(ctx, bubbles, cam, W, H, 1, win);
    assert.equal(puts.length, 1); assert.equal(draws.length, 1);
    assert.ok(puts[0].some((v, i) => i % 4 === 3 && v > 0), 'something drawn');
    assert.equal(bubbleStats.walls, 1, 'the two intersecting bubbles have a wall');
    for (let y = 0; y < 18; y++) for (let x = 0; x < W; x++) assert.equal(puts[0][(y * W + x) * 4 + 3], 0, 'nothing above the window');
    drawBubbles(ctx, bubbles, cam, W, H, 1.05, win);
    assert.equal(puts.length, 1, 'the same picture reused'); assert.equal(draws.length, 2);
    drawBubbles(ctx, bubbles, cam, W, H, 1.2, win);
    assert.equal(puts.length, 2, 'the drift stepped');
    drawBubbles(ctx, bubbles, camAt([1.5, -26, 4], [1.5, 0, 0]), W, H, 1.2, win);
    assert.equal(puts.length, 3, 'the camera moved');
    drawBubbles(ctx, bubbleSpheres([{ pos: [0, 0, 0], faction: 'meridian', pop: 1e6 }]), camAt([1.5, -26, 4], [1.5, 0, 0]), W, H, 1.2, win);
    assert.equal(puts.length, 4, 'a bubble gone');
  } finally { if (had === undefined) delete globalThis.document; else globalThis.document = had; }
});
