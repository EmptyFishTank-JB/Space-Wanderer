// The vehicles' game mesh (src/vehicles/model.js): the polygons triangulated, wound outward and not mirrored (starboard +Y is on the
// right of a view from behind, in the game's right-handed frame), each material drawn as it should be (emissive ones as lamps,
// thrust_glow tagged to brighten with the throttle, the glass as the game's canopy glass), the parts that swivel grouped by pivot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { vehicleMesh, unpack, triangulate, isFlatConvex, newell, materialLook, modelOf, triangleCount, shadowTriangles, craftSpec } from '../src/vehicles/model.js';
import { speedMeshOf, TINTS } from '../src/flight/speedermesh.js';
import { v3 } from '../src/flight/world3d.js';
import { ortho, hand } from '../src/flight/craft.js';

const IDS = ['hover-racer', 'hover-saucer'];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const area = (a, b, c) => Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;

test('triangulation: a fan for a flat convex polygon, two triangles for a bent quad, ear clipping for a concave one; always n - 2 triangles covering the same area', () => {
  const sq = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
  assert.ok(isFlatConvex(sq)); assert.deepEqual(triangulate(sq), [[0, 1, 2], [0, 2, 3]]);
  const bent = [[0, 0, 0], [1, 0, 0], [1, 1, 0.3], [0, 1, 0]];
  assert.ok(!isFlatConvex(bent)); assert.equal(triangulate(bent).length, 2);
  // an L (concave): six corners, four triangles, the area of the L (3)
  const L = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0], [1, 2, 0], [0, 2, 0]];
  assert.ok(!isFlatConvex(L));
  const t = triangulate(L);
  assert.equal(t.length, 4);
  assert.ok(Math.abs(t.reduce((s, [i, j, k]) => s + area(L[i], L[j], L[k]), 0) - 3) < 1e-9);
  for (const [i, j, k] of t) assert.ok(dot(cross(sub(L[j], L[i]), sub(L[k], L[i])), newell(L)) > 0, 'wound as the polygon is');
  // (the real data: the counts add up)
  for (const id of IDS) for (const lod of [0, 1]) {
    const polys = unpack(modelOf(id), lod), want = polys.reduce((n, p) => n + p.vertices.length - 2, 0);
    assert.equal(triangleCount(id, lod), want, `${id} lod ${lod}`);
    assert.ok(vehicleMesh(id, lod).length >= polys.length - 40 && vehicleMesh(id, lod).length <= want);
  }
});

/** Moller-Trumbore: the nearest hit of a ray on the triangles, { t, n } or null. */
function nearest(tris, o, d) {
  let best = null;
  for (const [a, b, c, n] of tris) {
    const e1 = sub(b, a), e2 = sub(c, a), p = cross(d, e2), det = dot(e1, p);
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det, s = sub(o, a), u = dot(s, p) * inv;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1), v = dot(d, q) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = dot(e2, q) * inv;
    if (t > 1e-6 && (!best || t < best.t)) best = { t, n };
  }
  return best;
}

test('the triangles are wound outward: seen from outside, from above, either side, in front and behind, the first thing a ray meets faces the ray (by its winding and by its normal)', () => {
  for (const [id, lod] of [['hover-racer', 1], ['hover-saucer', 1], ['hover-racer', 0], ['hover-saucer', 0]]) {
    const mesh = vehicleMesh(id, lod), tris = [];
    for (const q of mesh) for (let k = 1; k + 1 < q.pts.length; k++) tris.push([q.pts[0], q.pts[k], q.pts[k + 1], cross(sub(q.pts[k], q.pts[0]), sub(q.pts[k + 1], q.pts[0]))]);
    const [lo, hi] = modelOf(id).bounds, N = lod === 0 ? 12 : 24;
    const dirs = [[0, 0, -1], [0, -1, 0], [0, 1, 0], [-1, 0, 0], [1, 0, 0]];
    let n = 0, facing = 0, normalFacing = 0;
    for (const d of dirs) {
      // (rays from outside the bounds, on a grid across the model's face toward the ray)
      const ax = d[0] ? [1, 2] : d[1] ? [0, 2] : [0, 1];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const o = [0, 0, 0];
        o[ax[0]] = lo[ax[0]] + ((i + 0.5) / N) * (hi[ax[0]] - lo[ax[0]]); o[ax[1]] = lo[ax[1]] + ((j + 0.5) / N) * (hi[ax[1]] - lo[ax[1]]);
        const dim = d[0] ? 0 : d[1] ? 1 : 2;
        o[dim] = d[dim] > 0 ? lo[dim] - 5 : hi[dim] + 5;
        const h = nearest(tris, o, d);
        if (!h) continue;
        n++;
        if (dot(h.n, d) < 0) facing++; // (the winding: its right-hand normal points back at the ray)
      }
    }
    // (the polygon records' own unit normals agree with their winding)
    for (const q of mesh) { const w = newell(q.pts); if (dot(w, q.n) > 0) normalFacing++; }
    assert.ok(n > 300, `${id} ${lod}: ${n} rays hit`);
    assert.ok(facing / n > 0.985, `${id} lod ${lod}: ${facing} of ${n} first hits face out`);
    assert.equal(normalFacing, mesh.length, `${id} lod ${lod}: every normal is its winding's`);
  }
});

test('not mirrored: starboard (+Y) is on the right of a view from behind, in the flight\'s right-handed frame (r = f x u); the model is drawn with its y along r', () => {
  // (the frame a craft is flown in: its right is forward x up, as handedness.test.mjs has it)
  const cam = ortho([1, 0, 0], [0, 0, 1]); // (a camera behind the craft, looking where it points: the craft's own frame)
  assert.ok(v3.len(v3.sub(cam.r, v3.cross(cam.f, cam.u))) < 1e-9 && hand(cam) === -1);
  // a point of the model (x along f, y along r, z along u: how the renderer lays a mesh in the world) seen by that camera from 20 m behind and 3 up
  const world = (p) => v3.add(v3.add(v3.mul(cam.f, p[0]), v3.mul(cam.r, p[1])), v3.mul(cam.u, p[2]));
  const eye = world([-20, 0, 3]);
  const screenX = (p) => { const d = v3.sub(world(p), eye); return v3.dot(d, cam.r) / v3.dot(d, cam.f); };
  for (const id of IDS) {
    const M = modelOf(id), mesh = vehicleMesh(id, 0), mid = (name) => { const q = unpack(M, 0).filter((p) => p.part === name).flatMap((p) => p.vertices); return q.reduce((s, p) => s + p[1], 0) / q.length; };
    // the parts the artist named for a side are on that side (y < 0 port, y > 0 starboard), so +Y is starboard
    const sides = id === 'hover-racer' ? [['hull_port', 'hull_stbd'], ['thruster_1', 'thruster_4'], ['thruster_3', 'thruster_6']] : [['hatch_port', 'hatch_stbd'], ['nose_port', 'nose_stbd'], ['thruster_1', 'thruster_3']];
    for (const [port, stbd] of sides) assert.ok(mid(port) < -0.5 && mid(stbd) > 0.5, `${id}: ${port} ${mid(port)} / ${stbd} ${mid(stbd)}`);
    // and from behind the starboard ones are to the right of the port ones on the picture
    const at = (name) => { const q = unpack(M, 0).filter((p) => p.part === name).flatMap((p) => p.vertices); return screenX(q.reduce((s, p) => [s[0] + p[0] / q.length, s[1] + p[1] / q.length, s[2] + p[2] / q.length], [0, 0, 0])); };
    for (const [port, stbd] of sides) assert.ok(at(stbd) > at(port), `${id}: ${stbd} is right of ${port}`);
    // the nozzles: those named on the port side are at y < 0
    const ys = M.nozzles.map((z) => z.p[1]);
    assert.equal(ys.filter((y) => y < 0).length, ys.filter((y) => y > 0).length, 'as many to port as to starboard');
    // a render record's points are the export's, unmirrored (a point of the mesh is a point of the export)
    const mine = new Set(unpack(M, 0).flatMap((p) => p.vertices.map((v) => v.map((c) => c.toFixed(4)).join(','))));
    for (const q of mesh.slice(0, 500)) for (const p of q.pts) assert.ok(mine.has(p.map((c) => c.toFixed(4)).join(',')), 'a point of the export');
  }
});

test('materials: emissive ones are lamps (thrust_glow tagged thrust, screens glowing, lamps steady), glass is glass, the rest plain; the colors are the materials\'', () => {
  for (const id of IDS) {
    const M = modelOf(id), mesh = vehicleMesh(id, 0), byId = new Map(unpack(M, 0).map((p) => [p.part, p.material]));
    void byId;
    const kinds = {};
    for (const [k, m] of Object.entries(M.materials)) kinds[k] = materialLook(k, m);
    assert.deepEqual(kinds.thrust_glow, { c: [0x81, 0xe5, 0xff], kind: 'lamp', tag: 'thrust' });
    assert.equal(kinds.lamp.kind, 'lamp'); assert.equal(kinds.lamp.tag, undefined);
    assert.equal(kinds.screen.kind, 'lamp'); assert.equal(kinds.screen.tag, 'glow');
    assert.equal(kinds.glass.kind, 'glass'); assert.equal(kinds.white.kind, 'ext');
    assert.deepEqual(kinds.white.c, [0xce, 0xd0, 0xd2]);
    for (const k of Object.keys(M.materials)) if (M.materials[k].emissive) assert.equal(kinds[k].kind, 'lamp', k);
    // in the mesh: each kind turns up, the thrust lamps in the thrusters (and so on their pivots)
    for (const kind of ['ext', 'lamp', 'glass']) assert.ok(mesh.some((q) => q.kind === kind), `${id} has ${kind}`);
    const thrust = mesh.filter((q) => q.tag === 'thrust');
    assert.equal(thrust.length, M.nozzles.length, `${id}: a glow face a nozzle`);
    for (const q of thrust) { assert.ok(q.pv, 'the glow turns with its thruster'); assert.ok(q.n[0] < -0.9, 'faces aft'); }
    for (const q of mesh) { assert.equal(q.pts.length >= 3, true); assert.ok(Math.abs(Math.hypot(...q.n) - 1) < 1e-9); assert.ok(q.c.every((v) => v >= 0 && v <= 255)); }
  }
});

test('parts are grouped for the swivel: each pivot\'s parts carry its id and the pivot (and nothing else does)', () => {
  for (const id of IDS) {
    const M = modelOf(id), mesh = vehicleMesh(id, 0), light = vehicleMesh(id, 1);
    for (const m of [mesh, light]) {
      const groups = new Set(m.filter((q) => q.pv).map((q) => q.grp)); // (skids: the gear's parts have groups too now, for the card's posing; they are not pivots: tests/vehicles-skids.test.mjs)
      assert.deepEqual([...groups].sort(), M.pivots.map((p) => p.id).sort(), `${id}: a group for each pivot`);
      for (const q of m) if (q.pv) assert.equal(q.pv.id, q.grp); // (pivots only: the gear's groups are another test's)
      for (const pv of M.pivots) assert.ok(m.filter((q) => q.grp === pv.id).length > 20, `${pv.id} has its polygons`);
    }
    // the polygons of a pivot's part (and no other part) are the pivot's: thruster_N, not its mount
    const thr = unpack(M, 0).filter((p) => /^thruster_\d$/.test(p.part)).length;
    assert.equal(mesh.filter((q) => q.pv).length, thr); // (pivots only: the skids' groups carry no pivot)
  }
});

test('the game\'s mesh of a craft: the light one for a far one, a tint repaints the orange marking only, the meshes are cached; the placeholder is left alone', () => {
  for (const id of IDS) {
    const full = speedMeshOf({ mesh: 'speeder', craft: id, lod: 0 }), light = speedMeshOf({ mesh: 'speeder', craft: id, lod: 1 }), tinted = speedMeshOf({ mesh: 'speeder', craft: id, lod: 1, tint: 2 });
    assert.ok(full.tris > 12000 && light.tris < 3000 && light.tris > 1500, `${id}: ${full.tris} / ${light.tris}`);
    assert.equal(full, speedMeshOf({ mesh: 'speeder', craft: id, lod: 0 }), 'cached');
    assert.equal(tinted.length, light.length);
    const diff = tinted.filter((q, i) => q.c.join() !== light[i].c.join());
    assert.ok(diff.length > 10 && diff.every((q) => q.c.join() === TINTS[2].join()), `${id}: only the marking is repainted`);
    assert.equal(shadowTriangles(id).length, craftSpec(id).boxes.length * 12, 'the shadow is cast by the collision boxes');
  }
  const slab = speedMeshOf({ mesh: 'speeder', tint: 0 }), slab2 = speedMeshOf({ mesh: 'speeder', craft: 'placeholder', tint: 0 });
  assert.equal(slab, slab2); assert.ok(slab.length < 200);
});
