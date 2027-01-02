// TAA and temporal upscaling (src/render/taa.js, src/render/gpu/taa-gl.js, docs/taa/README.md): the jitter is a camera turn that moves the picture by the
// jitter at its middle; the resolve's matrices undo it; a rigid thing's move is exact in doubles and keeps its precision in float32 (a world's center millions of
// meters off); the motion spheres are the nearest, smallest first; the plan's modes (1X keeps its hard pixels: no jitter, no sharpening); the upscale's scales;
// the history's continuity; the settings rows; and the shaders' loops are ones FXC cannot unroll, with no derivative-taking texture() in a loop.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const T = await import('../src/render/taa.js');
const { RESOLVE_FS, SHARPEN_FS } = await import('../src/render/gpu/taa-gl.js');
const { noUnroll } = await import('../src/render/gpu/frame.js');
const G = await import('../src/render/graphics.js');
const UI = await import('../src/render/ui.js');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
/** A camera looking along f with up near u (right = f x u: the game's own way round). */
function camOf(p, f, u) { f = norm(f); const r = norm(cross(f, u)); return { p, f, r, u: cross(r, f) }; }
/** A world point (km) on the picture of cam (focal F, W x H): [x, y] in pixels. */
function project(cam, P, F, W, H) { const v = [P[0] - cam.p[0], P[1] - cam.p[1], P[2] - cam.p[2]], z = dot(v, cam.f); return [W / 2 + (F * dot(v, cam.r)) / z, H / 2 - (F * dot(v, cam.u)) / z]; }

test('the jitter: a Halton point in each pixel, the cycle repeats, the mean near the middle', () => {
  for (const n of [8, 16]) {
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { const [x, y] = T.jitterAt(i, n); assert.ok(x > -0.5 && x < 0.5 && y > -0.5 && y < 0.5); sx += x; sy += y; assert.deepEqual(T.jitterAt(i + n, n), [x, y]); assert.deepEqual(T.jitterAt(i - n, n), [x, y]); }
    assert.ok(Math.abs(sx / n) < 0.07 && Math.abs(sy / n) < 0.07, `mean ${sx / n}, ${sy / n}`);
  }
  assert.equal(T.halton(1, 2), 0.5); assert.equal(T.halton(3, 2), 0.75); assert.ok(Math.abs(T.halton(2, 3) - 2 / 3) < 1e-12);
});

test('the camera turn moves the picture by the jitter at its middle, the axes orthonormal and right-handed as before', () => {
  const cam = camOf([1e8, 2e7, -3e6], [0.3, -0.8, 0.2], [0, 0, 1]), F = 553.6, W = 640, H = 360;
  const ahead = [cam.p[0] + cam.f[0] * 0.5, cam.p[1] + cam.f[1] * 0.5, cam.p[2] + cam.f[2] * 0.5];
  for (const [jx, jy] of [[0.3, -0.2], [-0.45, 0.41], [0, 0]]) {
    const J = T.jitterCam(cam, jx, jy, F), [x, y] = project(J, ahead, F, W, H);
    assert.ok(Math.abs(x - (W / 2 + jx)) < 1e-4 && Math.abs(y - (H / 2 + jy)) < 1e-4, `${x}, ${y}`); // (to a ten-thousandth of a pixel: the turn's second-order terms)
    for (const a of [J.f, J.r, J.u]) assert.ok(Math.abs(dot(a, a) - 1) < 1e-12);
    assert.ok(Math.abs(dot(J.f, J.r)) < 1e-12 && Math.abs(dot(J.f, J.u)) < 1e-12 && Math.abs(dot(J.r, J.u)) < 1e-12);
    assert.ok(dot(cross(J.f, J.u), J.r) > 0.999, 'right = f x u, as the camera had it');
    // (and near the picture's edge the move is the jitter to within a hair: a turn, not a shift, grows only as 1 + x^2 / F^2)
    const edge = [cam.p[0] + (cam.f[0] + cam.r[0] * 0.5) * 10, cam.p[1] + (cam.f[1] + cam.r[1] * 0.5) * 10, cam.p[2] + (cam.f[2] + cam.r[2] * 0.5) * 10];
    const [x0] = project(cam, edge, F, W, H), [x1] = project(J, edge, F, W, H);
    assert.ok(Math.abs(x1 - x0 - jx) <= Math.abs(jx) * 0.3 + 1e-9);
  }
});

test('the resolve\'s matrices: what is drawn with the jittered camera is found again from the unjittered one', () => {
  const cam = camOf([0, 0, 0], [1, 0.2, -0.1], [0, 0, 1]), F = 553.6, W = 640, H = 360, J = T.jitterCam(cam, 0.37, -0.21, F);
  const M = T.resolveMats({ cam, camJ: J }, null);
  // (an output pixel's ray in camera space, mapped by MJ, projected: where the jittered picture has it)
  for (const [px, py] of [[320.5, 180.5], [10.5, 5.5], [600.5, 350.5]]) {
    const v0 = [(px - W / 2) / F, -(py - H / 2) / F, 1], vJ = T.m3v(M.MJ, v0), x = W / 2 + (F * vJ[0]) / vJ[2], y = H / 2 - (F * vJ[1]) / vJ[2];
    const world = [cam.r[0] * v0[0] + cam.u[0] * v0[1] + cam.f[0], cam.r[1] * v0[0] + cam.u[1] * v0[1] + cam.f[1], cam.r[2] * v0[0] + cam.u[2] * v0[1] + cam.f[2]];
    const [xj, yj] = project(J, world, F, W, H);
    assert.ok(Math.abs(x - xj) < 1e-6 && Math.abs(y - yj) < 1e-6);
  }
  assert.equal(M.MP, null);
  const prev = { cam: { ...cam, p: [-0.001, 0, 0] }, camJ: cam };
  const M2 = T.resolveMats({ cam, camJ: J }, prev);
  assert.ok(Math.abs(M2.dp[2] + 1 * dot(cam.f, [1, 0, 0])) < 1e-9, 'the last eye 1 m behind along x: dp in camera space');
  for (let i = 0; i < 9; i++) assert.ok(Math.abs(M2.MP[i] - [1, 0, 0, 0, 1, 0, 0, 0, 1][i]) < 1e-12);
});

test('a rigid move: a point on a turning, orbiting world is carried back exactly, and float32 keeps it to a centimeter', () => {
  const ax = norm([0.1, 0.2, 1]), e1 = norm(cross([0, 1, 0], ax)), e2 = cross(ax, e1), basis = [e1, e2, ax];
  const R = 6371, c1 = [1.2e8, 3.4e7, 1e5], c0 = [c1[0] - 0.49, c1[1] + 0.12, c1[2]], s1 = 1.234, s0 = s1 - 7.27e-5 / 60;
  const cur = T.spunFrame(c1, basis, s1), prev = T.spunFrame(c0, basis, s0);
  // a point on the ground now (km), and where it was: the same body coordinates, the frame then
  const local = [0.3, -0.5, 0.81], loc = norm(local).map((x) => x * (R + 0.2));
  const at = (fr) => [0, 1, 2].map((i) => fr.c[i] + fr.f[i] * loc[0] + fr.r[i] * loc[1] + fr.u[i] * loc[2]);
  const P1 = at(cur), P0 = at(prev);
  const eye = [P1[0] + 0.05, P1[1] - 0.2, P1[2] + 0.12], cam = camOf(eye, [P1[0] - eye[0], P1[1] - eye[1], P1[2] - eye[2]], ax), A = T.axesOf(cam);
  const m = T.rigidMove(cur, prev, A, eye);
  const toCam = (P) => { const v = [(P[0] - eye[0]) * 1000, (P[1] - eye[1]) * 1000, (P[2] - eye[2]) * 1000]; return [dot(A[0], v), dot(A[1], v), dot(A[2], v)]; };
  const Pc = toCam(P1), want = toCam(P0);
  const got = Pc.map((x, i) => x + T.m3v(m.E, Pc)[i] + m.t[i]);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - want[i]) < 1e-4, `doubles: ${got[i]} vs ${want[i]}`); // (a tenth of a millimeter: doubles at 1.2e11 m hold about 1e-5 m)
  // in float32, as the card does it (P, E and t each rounded)
  const f = Math.fround, P32 = Pc.map(f), E32 = m.E.map(f), t32 = m.t.map(f);
  const EP = [f(f(E32[0] * P32[0]) + f(E32[1] * P32[1]) + f(E32[2] * P32[2])), f(f(E32[3] * P32[0]) + f(E32[4] * P32[1]) + f(E32[5] * P32[2])), f(f(E32[6] * P32[0]) + f(E32[7] * P32[1]) + f(E32[8] * P32[2]))];
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(f(f(P32[i] + EP[i]) + t32[i]) - want[i]) < 0.01, `float32: off by ${f(f(P32[i] + EP[i]) + t32[i]) - want[i]} m`);
  // the sphere test sees the point inside the world's sphere (center in camera space)
  const d = Pc.map((x, i) => x - m.c[i]);
  assert.ok(Math.hypot(...d) < (R + 1) * 1000);
});

test('the motion spheres: things with no last place or a jump are left out; the nearest kept, smallest first; packed for the shader', () => {
  const cam = camOf([0, 0, 0], [1, 0, 0], [0, 0, 1]), ax = { f: [1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] };
  const things = [
    { key: 'ship', c: [0.2, 0, 0], ...ax, rad: 60 },
    { key: 'station', c: [3, 0, 0], ...ax, rad: 3000 },
    { key: 'new', c: [0.5, 0, 0], ...ax, rad: 20 },
    { key: 'jumped', c: [0.4, 0, 0], ...ax, rad: 20 },
    { key: 'world', c: [0, 0, -6372], ...ax, rad: 6.5e6, jumpKm: 1e5 },
  ];
  const prev = new Map([['ship', { c: [0.199, 0, 0], ...ax }], ['station', { c: [3, 0, 0], ...ax }], ['jumped', { c: [40, 0, 0], ...ax }], ['world', { c: [0.4, 0, -6372], ...ax }]]);
  const L = T.motionList(things, prev, cam);
  assert.deepEqual(L.map((m) => m.key), ['ship', 'station', 'world']);
  assert.ok(Math.abs(L[0].t[2] - 1) < 1e-6 || Math.abs(Math.hypot(...L[0].t) - 1) < 1e-6, 'the ship was 1 m behind: t is that meter');
  const L2 = T.motionList(things, prev, cam, { max: 2 });
  assert.equal(L2.length, 2); assert.ok(!L2.some((m) => m.key === 'world' && L2.length < 2));
  const P = T.packMotion(L);
  assert.equal(P.n, 3); assert.equal(P.C.length, T.TAA_OBJ * 4); assert.equal(P.E.length, T.TAA_OBJ * 12);
  assert.equal(P.C[3], 60); assert.equal(P.C[7], 3000);
});

test('the plan: TAA at 2X jitters and sharpens; at 1X it is the still mode (no jitter, no sharpening: the hard pixels kept); the upscale; off', () => {
  assert.equal(T.taaPlan({ aa: 'off', scale: 2 }), null);
  assert.equal(T.taaPlan({ aa: 'fxaa', scale: 2 }), null);
  const a = T.taaPlan({ aa: 'taa', scale: 2 });
  assert.equal(a.mode, 'taa'); assert.equal(a.jitter, true); assert.equal(a.s, 1); assert.ok(a.sharpen > 0); assert.equal(a.n, T.JITTER_N.taa);
  const s = T.taaPlan({ aa: 'taa', scale: 1 });
  assert.equal(s.mode, 'still'); assert.equal(s.jitter, false); assert.equal(s.sharpen, 0);
  const u = T.taaPlan({ aa: 'off', up: 4, scale: 2, out: 4 });
  assert.equal(u.mode, 'up'); assert.equal(u.s, 0.5); assert.equal(u.jitter, true); assert.equal(u.n, T.JITTER_N.up);
  assert.equal(T.taaPlan({ aa: 'taa', scale: 2, search: '?taa=0' }), null);
  assert.equal(T.taaPlan({ aa: 'off', scale: 2, search: '?taa=1' }).mode, 'taa');
  assert.equal(T.taaPlan({ aa: 'taa', scale: 2, search: '?taajitter=0' }).jitter, false);
  assert.equal(T.taaPlan({ aa: 'taa', scale: 2, search: '?taasharp=0' }).sharpen, 0);
});

test('the upscale draws at half the output scale, to a half step, never under 1X', () => {
  assert.equal(T.upScaleOf(2), 1); assert.equal(T.upScaleOf(1.5), 1); assert.equal(T.upScaleOf(3), 1.5); assert.equal(T.upScaleOf(4), 2); assert.equal(T.upScaleOf(6), 3);
  assert.equal(T.upScaleOf(6, 0.67), 4); assert.equal(T.upScaleOf(4, 0.67), 2.5); assert.equal(T.upScaleOf(1), 1);
});

test('the history holds only for the frame right after, at the same sizes and mode, in the same scene, with no cut', () => {
  const cam = camOf([0, 0, 0], [1, 0, 0], [0, 0, 1]), scene = {};
  const base = { cam, Wo: 640, Ho: 360, Wr: 320, Hr: 180, mode: 'up', frame: 10, scene };
  assert.equal(T.historyOk({ ...base, frame: 11 }, base), true);
  assert.equal(T.historyOk({ ...base, frame: 12 }, base), false, 'a frame missed (a held picture)');
  assert.equal(T.historyOk({ ...base, frame: 11, Wo: 960 }, base), false);
  assert.equal(T.historyOk({ ...base, frame: 11, mode: 'taa' }, base), false);
  assert.equal(T.historyOk({ ...base, frame: 11, scene: {} }, base), false);
  assert.equal(T.historyOk({ ...base, frame: 11, cam: camOf([0, 0, 0], [0, 1, 0], [0, 0, 1]) }, base), false, 'a cut: the view turned 90 degrees');
  assert.equal(T.historyOk(base, null), false);
});

test('the settings: ANTI-ALIASING has TAA; RENDER SCALE has an upscale for each offered scale over 1X, its output the render scale', () => {
  const aa = G.GFX.find((r) => r.id === 'aa'), rs = G.GFX.find((r) => r.id === 'renderScale');
  assert.ok(aa.values.includes('taa'));
  assert.deepEqual(G.UP_VALUES, UI.RENDER_SCALES.filter((s) => s > 1).map((s) => `up${s}`));
  for (const v of G.UP_VALUES) { assert.ok(rs.values.includes(v)); assert.ok(G.upOut(v) <= UI.SCALE_MAX_ENABLED, 'no scale past the enabled ones'); }
  assert.equal(G.setGfx('renderScale', 'up2'), 'up2');
  assert.equal(UI.renderScale(), 2); assert.equal(G.scaleOut(), 2); assert.deepEqual(G.upPlan(''), { out: 2, ratio: T.UP_RATIO });
  assert.equal(G.presetOf(), 'CUSTOM');
  assert.ok(JSON.parse(store.get('space-wanderer.graphics')).upTo === 2, 'kept');
  assert.equal(G.setGfx('renderScale', 2), 2);
  assert.equal(G.upPlan(''), null); assert.equal(G.scaleOut(), 2);
  assert.equal(G.setGfx('renderScale', 'auto'), 'auto'); assert.equal(G.scaleOut(), 'auto'); assert.equal(G.upPlan(''), null);
  assert.deepEqual(G.upPlan('?rscale=6&taau=0.5'), { out: UI.renderScale(), ratio: 0.5 });
  assert.equal(G.setGfx('renderScale', 'up7'), 'auto', 'a value the row does not take is refused');
  assert.ok(G.upNote('up2', (s) => `${320 * s}X${180 * s}`).includes('640X360'));
  G.setGfx('renderScale', 1);
});

test('the shaders: every loop is one FXC cannot unroll, no texture() with derivatives inside one, and the motion loop is bounded by TAA_OBJ', () => {
  for (const src of [RESOLVE_FS, SHARPEN_FS]) {
    const out = noUnroll(src);
    const loops = src.match(/for\s*\(/g) || [];
    if (loops.length) assert.ok(out.includes('uNoUnroll'), 'the loops made un-unrollable');
    // (the loops' bodies: texelFetch only, never texture(), whose derivatives a loop FXC cannot unroll would make it reject)
    for (const m of src.matchAll(/for\s*\([^)]*\)\s*\{/g)) {
      let depth = 0, i = m.index + m[0].length - 1, body = '';
      for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') depth++; if (ch === '}') { depth--; if (!depth) break; } body += ch; }
      assert.ok(!/\btexture\s*\(/.test(body), 'no texture() inside a loop');
    }
  }
  assert.ok(RESOLVE_FS.includes(`k < ${T.TAA_OBJ}`));
});
