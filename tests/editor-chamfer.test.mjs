// The editor's chamfer (src/editor/chamfer.js, and ops.js for a design's parts): edges beveled by a distance, exact
// on convex parts, any convex edge on others, refusing with the reason what it can't do cleanly. Tested by face
// counts, closedness and volume: a box's edge chamfer removes d·d/2 times the edge's length.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chamfer, convexEdges } from '../src/editor/chamfer.js';
import { sweep, profiles } from '../src/editor/sweep.js';
import { box, cylinder, prism, wedge, sphere, cone } from '../src/editor/primitives.js';
import { validateMesh, meshVolume, meshEdges, faceNormal, meshBounds } from '../src/editor/mesh.js';
import { createDesign, addPrimitive, addObject, getObject } from '../src/editor/design.js';
import { chamferObject, chamferableEdges, meshInfo } from '../src/editor/ops.js';
import { createHistory, commit, undo } from '../src/editor/history.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const sound = (m) => { const v = validateMesh(m, { closed: true }); assert.ok(v.ok, v.problems.join('; ')); };
const edgeAlong = (m, test) => meshEdges(m).map((e) => [e.a, e.b]).find(([a, b]) => test(m.vertices[a], m.vertices[b]));

test("one edge of a box: a face more, two corners more, d·d/2 times the edge's length gone", () => {
  for (const [size, d] of [[[2, 2, 2], 0.2], [[3, 1, 0.5], 0.1], [[1, 4, 2], 0.35]]) {
    const b = box({ size });
    // the edge along X at +Y, +Z
    const e = edgeAlong(b, (p, q) => p[1] > 0 && q[1] > 0 && p[2] > 0 && q[2] > 0);
    const r = chamfer(b, { edges: [e], distance: d });
    assert.ok(r.ok, r.reason);
    sound(r.mesh);
    assert.equal(r.mesh.faces.length, 7);
    assert.equal(r.mesh.vertices.length, 10);
    near(meshVolume(r.mesh), size[0] * size[1] * size[2] - (d * d) / 2 * size[0]);
    // the new face leans evenly between the two it replaced
    const f = r.mesh.faces.find((x) => { const n = faceNormal(r.mesh.vertices, x.loop); return n[1] > 0.1 && n[2] > 0.1; });
    const n = faceNormal(r.mesh.vertices, f.loop);
    near(n[1], Math.SQRT1_2); near(n[2], Math.SQRT1_2);
  }
});

test("every edge of a box: exactly the box with each cutting plane's far side cut off", () => {
  const [X, Y, Z] = [2, 3, 4], d = 0.25, r = chamfer(box({ size: [X, Y, Z] }), { edges: 'all', distance: d });
  assert.ok(r.ok, r.reason);
  sound(r.mesh);
  assert.equal(r.chamfered, 12);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.mesh.faces.length, 18);
  assert.equal(r.mesh.vertices.length, 32);
  // inclusion-exclusion: 12 prisms of d²/2 by their edge, less where three meet at each corner
  near(meshVolume(r.mesh), X * Y * Z - 2 * d * d * (X + Y + Z) + 6 * d * d * d);
  // and every corner of the result lies within every plane (the box's and the cuts')
  const h = [X / 2, Y / 2, Z / 2];
  for (const p of r.mesh.vertices) {
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(p[k]) <= h[k] + 1e-12);
    for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) assert.ok(Math.abs(p[i]) + Math.abs(p[j]) <= h[i] + h[j] - d + 1e-12);
  }
});

test("convex parts with corners of many faces (a cone's tip, a sphere's poles) and of three (a cylinder's rim)", () => {
  const c = cylinder({ radius: 0.5, height: 1, sides: 8 });
  const r = chamfer(c, { edges: 'all', distance: 0.05 });
  assert.ok(r.ok, r.reason);
  sound(r.mesh);
  assert.equal(r.mesh.faces.length, 10 + 24);
  for (const m of [cone({ sides: 6 }), sphere({ segments: 8, rings: 4 }), wedge()]) {
    const s = chamfer(m, { edges: 'all', distance: 0.03 });
    assert.ok(s.ok, s.reason);
    sound(s.mesh);
    assert.equal(s.mesh.faces.length, m.faces.length + meshEdges(m).length);
    assert.ok(meshVolume(s.mesh) < meshVolume(m));
  }
  // a cone's tip: one edge up to it, the tip cut by the plane's far side only
  const k = cone({ sides: 6, radius: 0.5, height: 1 });
  const up = edgeAlong(k, (p, q) => p[2] > 0.4 || q[2] > 0.4);
  const t = chamfer(k, { edges: [up], distance: 0.02 });
  assert.ok(t.ok, t.reason);
  sound(t.mesh);
});

test('an L-shaped section: its convex edges chamfer exactly (those ending at the inner corner too), its concave edge is refused', () => {
  const L = prism({ outline: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], height: 1 }), V = 3, d = 0.1;
  const inner = edgeAlong(L, (p, q) => p[0] === 1 && p[1] === 1 && q[0] === 1 && q[1] === 1);
  const r = chamfer(L, { edges: [inner], distance: d });
  assert.equal(r.ok, false);
  assert.match(r.reason, /concave/);
  // the top edge from the outer corner (2, 1) to the inner (1, 1): 1 m long, ends on the inner corner
  const top = edgeAlong(L, (p, q) => p[2] > 0 && q[2] > 0 && p[1] === 1 && q[1] === 1);
  const t = chamfer(L, { edges: [top], distance: d });
  assert.ok(t.ok, t.reason);
  sound(t.mesh);
  near(meshVolume(t.mesh), V - (d * d) / 2 * 1);
  // every edge of it: all but the concave one
  const all = chamfer(L, { edges: 'all', distance: d });
  assert.ok(all.ok, all.reason);
  sound(all.mesh);
  assert.equal(all.chamfered, 17);
  assert.equal(all.skipped.length, 1);
  assert.match(all.skipped[0].reason, /concave/);
  assert.equal(convexEdges(L).length, 17);
  // the inner corner mitered: the two chamfers there meet along one edge from the top down to the concave edge
  assert.ok(all.mesh.vertices.some((p) => Math.abs(p[0] - (1 - d)) < 1e-9 && Math.abs(p[1] - (1 - d)) < 1e-9 && Math.abs(p[2] - 0.5) < 1e-9));
});

test('what it cannot do cleanly is refused with the reason, and the mesh given is left as it was', () => {
  const b = box({ size: [2, 2, 0.1] }), before = JSON.stringify(b);
  const e = edgeAlong(b, (p, q) => p[1] > 0 && q[1] > 0 && p[2] > 0 && q[2] > 0);
  const big = chamfer(b, { edges: [e], distance: 0.5 });
  assert.equal(big.ok, false);
  assert.match(big.reason, /run past its ends|too large/);
  assert.equal(JSON.stringify(b), before);
  assert.match(chamfer(b, { edges: [[0, 6]], distance: 0.1 }).reason, /no such edge/);
  assert.match(chamfer(b, { edges: [e], distance: 0 }).reason, /more than zero/);
  // an open mesh
  const open = { vertices: b.vertices, faces: b.faces.slice(1) };
  assert.match(chamfer(open, { edges: 'all', distance: 0.01 }).reason, /isn't closed/);
  // an edge between two faces flat with each other: a box whose top is in two halves
  const vs = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [0, -1, 1], [0, 1, 1]];
  const split = { vertices: vs, faces: [[0, 3, 2, 1], [4, 8, 9, 7], [8, 5, 6, 9], [0, 1, 5, 8, 4], [2, 3, 7, 9, 6], [1, 2, 6, 5], [0, 4, 7, 3]].map((loop) => ({ loop, finish: 'steel' })) };
  sound(split);
  assert.match(chamfer(split, { edges: [[8, 9]], distance: 0.1 }).reason, /flat with each other/);
});

test("a design's part chamfered in meters as it's seen (its scale folded in), with its finish, and undone", () => {
  const d = createDesign(), h = createHistory(d);
  const id = addPrimitive(d, 'box', { size: [1, 1, 1] }, { finish: 'steel', transform: { scale: [3, 1, 1] } });
  const o = getObject(d, id), before = JSON.stringify(d);
  assert.equal(chamferableEdges(d, id).length, 12);
  const e = edgeAlong(o.mesh, (p, q) => p[1] > 0 && q[1] > 0 && p[2] > 0 && q[2] > 0);
  const r = commit(h, 'Chamfer', (x) => chamferObject(x, id, { edges: [e], distance: 0.1, finish: 'hazard' }));
  assert.ok(r.ok, r.reason);
  assert.deepEqual(o.transform.scale, [1, 1, 1]);
  assert.deepEqual(meshBounds(o.mesh), { min: [-1.5, -0.5, -0.5], max: [1.5, 0.5, 0.5] });
  near(meshInfo(d, id).volume, 3 - 0.01 / 2 * 3);
  assert.equal(o.mesh.faces.filter((f) => f.finish === 'hazard').length, 1);
  assert.equal(o.source, undefined, 'no longer the primitive it was made as');
  // refused: nothing changes, no step
  const bad = commit(h, 'Chamfer', (x) => chamferObject(x, id, { edges: [[0, 6]], distance: 0.1 }));
  assert.equal(bad.ok, false);
  assert.equal(h.past.length, 1);
  undo(h);
  assert.equal(JSON.stringify(d), before);
  // a group has no faces of its own
  const g = addObject(d, { name: 'Group' });
  assert.match(chamferObject(d, g, { distance: 0.1 }).reason, /no faces of its own/);
});

test('a bent sweep and a T-shaped section: every convex edge chamfered, the flat and concave ones skipped with why', () => {
  // a beam bent at a right angle: its top and bottom are each two faces flat with each other, merged before cutting
  const beam = sweep({ profile: profiles.rect(0.4, 0.2), path: [[0, 0, 0], [2, 0, 0], [2, 2, 0]] });
  const r = chamfer(beam, { edges: 'all', distance: 0.02 });
  assert.ok(r.ok, r.reason);
  sound(r.mesh);
  assert.equal(r.chamfered, 17);
  assert.equal(r.skipped.filter((s) => /flat with each other/.test(s.reason)).length, 2);
  assert.equal(r.skipped.filter((s) => /concave/.test(s.reason)).length, 1);
  assert.ok(meshVolume(r.mesh) < meshVolume(beam));
  const T = prism({ outline: [[0, 0], [3, 0], [3, 1], [2, 1], [2, 3], [1, 3], [1, 1], [0, 1]], height: 0.5 });
  const t = chamfer(T, { edges: 'all', distance: 0.05 });
  assert.ok(t.ok, t.reason);
  sound(t.mesh);
  assert.equal(t.chamfered, 22);
  assert.ok(t.skipped.length === 2 && t.skipped.every((s) => /concave/.test(s.reason)));
});
