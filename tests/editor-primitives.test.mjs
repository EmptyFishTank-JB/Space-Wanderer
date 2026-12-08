// The editor's primitives (src/editor/primitives.js): each a closed mesh, faces flat and outward, the volume it
// should have, its parameters checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/editor/primitives.js';
import { validateMesh, meshVolume, isClosed, faceNormal, faceCenter, meshBounds } from '../src/editor/mesh.js';
import { sub, dot } from '../src/editor/vec.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
/** Every face of a convex mesh faces away from its middle. */
function outward(m) {
  const c = m.vertices.reduce((s, p) => s.map((v, k) => v + p[k] / m.vertices.length), [0, 0, 0]);
  return m.faces.every((f) => dot(faceNormal(m.vertices, f.loop), sub(faceCenter(m.vertices, f.loop), c)) > 0);
}
const ngonArea = (n, r) => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);

test('every primitive is a closed mesh of flat faces wound outward, with its finish', () => {
  for (const kind of Object.keys(P.PRIMITIVES)) {
    const m = P.primitive(kind, { finish: 'teal' });
    const v = validateMesh(m, { closed: true });
    assert.ok(v.ok, `${kind}: ${v.problems.join('; ')}`);
    assert.ok(isClosed(m), kind);
    assert.ok(meshVolume(m) > 0, kind);
    assert.ok(m.faces.every((f) => f.finish === 'teal'), kind);
    if (kind !== 'prism') assert.ok(outward(m), `${kind} faces outward`);
  }
});

test('the primitives have the volumes and face counts they should', () => {
  near(meshVolume(P.box({ size: [2, 3, 4] })), 24);
  assert.equal(P.box().faces.length, 6);
  const w = P.wedge({ size: [2, 1, 3] });
  near(meshVolume(w), 3);
  assert.equal(w.faces.length, 5);
  // the wedge's slope falls toward +X: its top edge is at the back
  assert.ok(w.vertices.filter((p) => p[2] > 0).every((p) => p[0] < 0));
  const c = P.cylinder({ radius: 0.5, height: 2, sides: 12 });
  near(meshVolume(c), ngonArea(12, 0.5) * 2);
  assert.equal(c.faces.length, 14);
  const k = P.cone({ radius: 1, height: 3, sides: 8 });
  near(meshVolume(k), ngonArea(8, 1) * 3 / 3);
  assert.equal(k.faces.length, 9);
  const fr = P.cone({ radius: 1, topRadius: 0.5, height: 2, sides: 10 }), A1 = ngonArea(10, 1), A2 = ngonArea(10, 0.5);
  near(meshVolume(fr), (2 / 3) * (A1 + A2 + Math.sqrt(A1 * A2)));
  const s = P.sphere({ radius: 1, segments: 16, rings: 8 });
  assert.equal(s.faces.length, 16 * 8);
  assert.ok(meshVolume(s) < (4 / 3) * Math.PI && meshVolume(s) > 0.9 * (4 / 3) * Math.PI);
  assert.ok(s.vertices.every((p) => Math.abs(Math.hypot(...p) - 1) < 1e-12), "the sphere's corners on its radius");
  const pl = P.plate({ size: [2, 1], thickness: 0.1, corner: 0.2 });
  near(meshVolume(pl), (2 * 1 - 2 * 0.2 * 0.2) * 0.1);
  assert.equal(pl.faces.length, 10);
  const L = P.prism({ outline: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], height: 0.5 });
  near(meshVolume(L), 1.5);
  assert.equal(L.faces.length, 8);
  // centered on the origin
  const b = meshBounds(P.box({ size: [2, 4, 6] }));
  assert.deepEqual(b, { min: [-1, -2, -3], max: [1, 2, 3] });
});

test('an outline given clockwise still makes an outward prism; bad parameters are refused with the reason', () => {
  const cw = P.prism({ outline: [[0, 0], [0, 1], [1, 1], [1, 0]], height: 1 });
  near(meshVolume(cw), 1);
  assert.throws(() => P.box({ size: [1, 0, 1] }), /size y must be a positive number/);
  assert.throws(() => P.cylinder({ sides: 2 }), /sides must be a whole number of at least 3/);
  assert.throws(() => P.sphere({ rings: 1 }), /rings/);
  assert.throws(() => P.plate({ size: [1, 1], corner: 0.6 }), /corner/);
  assert.throws(() => P.prism({ outline: [[0, 0], [1, 1], [2, 2]] }), /no area/);
  assert.throws(() => P.primitive('torus'), /no primitive called torus/);
  // parameters left out come from PRIMITIVES
  assert.deepEqual(meshBounds(P.primitive('box', {})), { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] });
});
