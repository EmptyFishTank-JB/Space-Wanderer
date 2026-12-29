// The .glb axes turned into the game's (src/models/glb/axes.js, bake.js): +X fore, +Y starboard, +Z up from a +Y-up file (Blender's default export)
// and a +Z-up one (its "+Y up" off), each a mirror of Blender's own frame; the faces stay outward through both, through a mirrored node and through
// instancing; the file's word on its up (the scene's `up` property) and the override.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AXES, axisMatrix, upOf, toGame } from '../src/models/glb/axes.js';
import { gameXf } from '../src/models/glb/bake.js';
import { M4 } from '../src/models/glb/gltf.js';
import { make, boxPrim, facesOf, placed, yawR, GAME } from './glb-fixtures.mjs';

const near = (a, b, e = 1e-4) => a.every((v, i) => Math.abs(v - b[i]) < e);

test('the matrices: a +Y-up file is (X, Z, Y) in the game, a +Z-up file (X, -Y, Z); both mirror Blender, game is the identity', () => {
  assert.deepEqual(toGame(AXES.y, [1, 2, 3]), [1, 3, 2]);
  assert.deepEqual(toGame(AXES.z, [1, 2, 3]), [1, -2, 3]);
  assert.deepEqual(toGame(AXES.game, [1, 2, 3]), [1, 2, 3]);
  const det = (A) => A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
  assert.equal(det(AXES.y), -1); assert.equal(det(AXES.z), -1); assert.equal(det(AXES.game), 1);
  // Blender's (bx, by, bz), fore +X, port +Y: the game's starboard is -by. Blender's +Y-up export writes (bx, bz, -by).
  const b = [5, 2, 7], file = [b[0], b[2], -b[1]];
  assert.deepEqual(toGame(AXES.y, file), [5, -2, 7]);
  // a yaw turns after the turnover
  assert.ok(near(toGame(axisMatrix('z', 90), [1, 0, 0]), [0, 1, 0]));
});

test('which up: the override, else the file\'s own word (scene or asset extras), else glTF\'s +Y', () => {
  assert.equal(upOf({ extras: {} }), 'y');
  assert.equal(upOf({ extras: { up: 'Z' } }), 'z');
  assert.equal(upOf({ extras: { sw_up: '+Z' } }), 'z');
  assert.equal(upOf({ extras: { up: 'Z' } }, 'y'), 'y');
  assert.equal(upOf({}, 'game'), 'game');
  assert.throws(() => upOf({}, 'x'), /unknown up/);
});

for (const up of ['y', 'z']) {
  test(`a game-frame box through a +${up.toUpperCase()}-up file comes back in place with its faces outward`, async () => {
    const r = await make((w) => [w.node({ name: 'box', mesh: w.mesh('box', [{ ...boxPrim([30, -12, 4], [3, 2, 1], up), mat: w.material({ name: 'm', base: [1, 1, 1, 1] }) }]) })], { sceneExtras: up === 'z' ? { up: 'Z' } : undefined });
    const A = r.asset;
    assert.equal(A.up, up);
    assert.ok(near(A.lo, [27, -14, 3]) && near(A.hi, [33, -10, 5]), `${A.lo} ${A.hi}`);
    for (const f of facesOf(A.chunks[0])) {
      const out = [f.m[0] - 30, f.m[1] + 12, f.m[2] - 4];
      assert.ok(f.n[0] * out[0] + f.n[1] * out[1] + f.n[2] * out[2] > 0, 'outward');
      // the plane's offset is the face's own: every corner on it
      for (const p of f.p) assert.ok(Math.abs((p[0] - A.chunks[0].center[0]) * f.n[0] + (p[1] - A.chunks[0].center[1]) * f.n[1] + (p[2] - A.chunks[0].center[2]) * f.n[2] - f.d) < 1e-3);
    }
  });
}

test('a wrong up override turns the model over (what the override is for)', async () => {
  const build = (w) => [w.node({ name: 'box', mesh: w.mesh('box', [{ ...boxPrim([0, 0, 10], [1, 1, 1], 'z'), mat: w.material({ name: 'm', base: [1, 1, 1, 1] }) }]) })];
  const rz = await make(build, { bake: { up: 'z' } }), ry = await make(build);
  assert.ok(near(rz.asset.chunks[0].center, [0, 0, 10]));
  assert.ok(near(ry.asset.chunks[0].center, [0, 10, 0]), 'read as +Y up, the +Z-up file lies on its side');
});

test('a mirrored node (a negative scale) keeps its faces outward; a node turned and moved is placed as the game frame says', async () => {
  const r = await make((w) => {
    const m = w.material({ name: 'm', base: [1, 1, 1, 1] }), mesh = w.mesh('b', [{ ...boxPrim([2, 0, 0], [1, 0.5, 0.25]), mat: m }]);
    return [w.node({ name: 'mirrored', mesh, translation: [0, 0, 0], scale: [-1, 1, 1] }), w.node({ name: 'turned', mesh: w.mesh('c', [{ ...boxPrim([2, 0, 0], [1, 0.5, 0.25]), mat: m }]), ...placed('y', yawR(Math.PI / 2), [0, 0, 20]) })];
  });
  const faces = r.asset.chunks.flatMap(facesOf);
  const mir = faces.filter((f) => f.m[2] < 10), turned = faces.filter((f) => f.m[2] > 10);
  for (const f of mir) { const o = [f.m[0] + 2, f.m[1], f.m[2]]; assert.ok(f.n[0] * o[0] + f.n[1] * o[1] + f.n[2] * o[2] > 0, 'mirrored: still outward'); }
  // turned a quarter about +Z (fore toward starboard): the box at +2 fore now stands at +2 starboard
  const c = [0, 1, 2].map((k) => turned.reduce((s, f) => s + f.m[k], 0) / turned.length);
  assert.ok(near(c, [0, 2, 20], 1e-3), `${c}`);
  for (const f of turned) { const o = [f.m[0], f.m[1] - 2, f.m[2] - 20]; assert.ok(f.n[0] * o[0] + f.n[1] * o[1] + f.n[2] * o[2] > 0); }
});

test('a placement in the game frame: rotation and uniform scale kept (a mirror allowed), an uneven scale flagged', () => {
  const A = axisMatrix('y');
  const q = GAME.quat('y', yawR(0.7)), M = M4.trs(GAME.point('y', [1, 2, 3]), q, [2, 2, 2]), x = gameXf(M, A);
  assert.ok(x.uniform);
  assert.ok(Math.abs(x.s - 2) < 1e-9);
  assert.ok(near(x.t, [1, 2, 3]));
  assert.ok(near(x.R, yawR(0.7), 1e-6), `${x.R}`);
  assert.ok(gameXf(M4.trs([0, 0, 0], [0, 0, 0, 1], [-1, 1, 1]), A).uniform, 'a mirror is still a uniform scale');
  assert.ok(!gameXf(M4.trs([0, 0, 0], [0, 0, 0, 1], [1, 2, 1]), A).uniform);
});

test('an instanced mesh with an uneven scale is merged into the static chunks, its faces outward', async () => {
  const r = await make((w) => { const m = w.material({ name: 'm', base: [1, 1, 1, 1] }), mesh = w.mesh('kit_x', [{ ...boxPrim([0, 0, 0], [1, 1, 1]), mat: m }]); return [w.node({ name: 'a', mesh, scale: [1, 3, 1] }), w.node({ name: 'b', mesh, translation: [10, 0, 0] })]; });
  assert.equal(r.asset.instances.length, 1);
  assert.equal(r.asset.stats.staticTris, 12);
  for (const f of facesOf(r.asset.chunks[0])) assert.ok(f.n[0] * f.m[0] + f.n[1] * f.m[1] + f.n[2] * f.m[2] > 0);
});
