// The editor's sweep (src/editor/sweep.js): a profile along a path, open or closed, scaled and twisted, capped or
// open; always a sound mesh: flat faces, wound outward, none without area.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sweep, profiles } from '../src/editor/sweep.js';
import { validateMesh, meshVolume, isClosed, faceNormal, faceCenter, faceArea, meshEdges, meshBounds } from '../src/editor/mesh.js';
import { sub, dot } from '../src/editor/vec.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const sound = (m, closed = true) => { const v = validateMesh(m, { closed }); assert.ok(v.ok, v.problems.join('; ')); };
function outwardFrom(m, c) { return m.faces.every((f) => dot(faceNormal(m.vertices, f.loop), sub(faceCenter(m.vertices, f.loop), c)) > -1e-12); }
const area2 = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };

test('a rectangle along a straight line is a box: six faces, its volume, outward', () => {
  const m = sweep({ profile: profiles.rect(0.4, 0.2), path: [[0, 0, 0], [3, 0, 0]] });
  sound(m);
  assert.equal(m.faces.length, 6);
  assert.equal(m.vertices.length, 8);
  near(meshVolume(m), 0.4 * 0.2 * 3);
  assert.ok(outwardFrom(m, [1.5, 0, 0]));
  // the profile's x to the path's right, its y up (+Z by default)
  assert.deepEqual(meshBounds(m).min.map((v) => +v.toFixed(9)), [0, -0.2, -0.1]);
});

test('bends are mitered so the sides stay flat quads, and the volume is the profile times the path', () => {
  const prof = profiles.ngon(6, 0.3), A = area2(prof);
  const path = [[0, 0, 0], [2, 0, 0], [2, 2, 0], [4, 2, 1.5]];
  const m = sweep({ profile: prof, path });
  sound(m);
  assert.equal(m.faces.length, 6 * 3 + 2, 'no side split: every side a flat quad');
  const L = path.slice(1).reduce((s, p, i) => s + Math.hypot(...sub(p, path[i])), 0);
  near(meshVolume(m), A * L, 1e-9);
});

test('a closed path is a ring with no caps, closed, its twist evened out so it meets itself', () => {
  const prof = profiles.ngon(6, 0.3), A = area2(prof);
  const flat = sweep({ profile: prof, path: [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]], closed: true });
  sound(flat);
  assert.equal(flat.faces.length, 24);
  near(meshVolume(flat), A * 8, 1e-9);
  // out of a plane, the frame carried round comes back turned: still a closed, sound ring
  const bent = sweep({ profile: prof, path: [[0, 0, 0], [2, 0, 0], [2, 2, 1], [0, 2, 0]], closed: true });
  sound(bent);
  assert.ok(isClosed(bent));
  // a whole turn of twist round a closed path is fine; part of one can't meet itself
  sound(sweep({ profile: profiles.rect(0.3, 0.1), path: [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]], closed: true, twist: 360 }));
  assert.throws(() => sweep({ profile: prof, path: [[0, 0, 0], [2, 0, 0], [2, 2, 0]], closed: true, twist: 90 }), /whole turns/);
});

test('scale and twist along the path: sides that would bend are split into flat triangles, nothing degenerate', () => {
  const m = sweep({ profile: profiles.rect(0.4, 0.2), path: [[0, 0, 0], [2, 0, 0], [2, 2, 0]], twist: 90, scale: { from: 1, to: 0.5 } });
  sound(m);
  assert.ok(m.faces.some((f) => f.loop.length === 3), 'twisted sides split');
  assert.ok(m.faces.every((f) => faceArea(m.vertices, f.loop) > 1e-9));
  assert.ok(meshVolume(m) > 0);
  // scaled straight (no twist), the sides are flat trapezoids: no split
  const taper = sweep({ profile: profiles.rect(1, 1), path: [[0, 0, 0], [0, 0, 2]], up: [1, 0, 0], scale: [1, 0.5] });
  sound(taper);
  assert.equal(taper.faces.length, 6);
  near(meshVolume(taper), (2 / 3) * (1 + 0.25 + 0.5));
  // to a point: a pyramid (the end's cap has no area and goes)
  const pyramid = sweep({ profile: profiles.rect(1, 1), path: [[0, 0, 0], [3, 0, 0]], scale: { from: 1, to: 0 } });
  sound(pyramid);
  assert.equal(pyramid.faces.length, 5);
  assert.equal(pyramid.vertices.length, 5);
  near(meshVolume(pyramid), 1);
  // one scale per point, and a function of the distance along (0..1), with x and y apart
  sound(sweep({ profile: profiles.ngon(5, 0.2), path: [[0, 0, 0], [1, 0, 0], [2, 1, 0]], scale: [1, 2, 1] }));
  const f = sweep({ profile: profiles.rect(1, 1), path: [[0, 0, 0], [1, 0, 0]], scale: (t) => [1 + t, 1] });
  sound(f);
  near(meshVolume(f), 1.5);
});

test('ends left open: not closed, the two open rings its only open edges; a concave profile gives flat caps', () => {
  const m = sweep({ profile: profiles.rect(0.4, 0.2), path: [[0, 0, 0], [2, 0, 0], [2, 1, 0]], caps: false });
  sound(m, false);
  assert.ok(!isClosed(m));
  assert.equal(meshEdges(m).filter((e) => e.uses.length === 1).length, 8);
  const L = [[0, 0], [1, 0], [1, 0.2], [0.2, 0.2], [0.2, 1], [0, 1]];
  const s = sweep({ profile: L, path: [[0, 0, 0], [0, 0, 2]], up: [1, 0, 0] });
  sound(s);
  near(meshVolume(s), area2(L) * 2);
  // a profile given clockwise is turned round: still outward
  const cw = sweep({ profile: [...profiles.rect(1, 1)].reverse(), path: [[0, 0, 0], [1, 0, 0]] });
  near(meshVolume(cw), 1);
});

test('inputs that cannot make a sound mesh are refused with the reason', () => {
  const p = profiles.rect(0.2, 0.2);
  assert.throws(() => sweep({ profile: p, path: [[0, 0, 0]] }), /two or more distinct points/);
  assert.throws(() => sweep({ profile: p, path: [[0, 0, 0], [0, 0, 0]] }), /two or more distinct points/);
  assert.throws(() => sweep({ profile: p, path: [[0, 0, 0], [1, 0, 0], [0, 0, 0]] }), /doubles back/);
  assert.throws(() => sweep({ profile: [[0, 0], [1, 0]], path: [[0, 0, 0], [1, 0, 0]] }), /three or more points/);
  assert.throws(() => sweep({ profile: [[0, 0], [1, 1], [1, 0], [0, 1]], path: [[0, 0, 0], [1, 0, 0]] }), /crosses itself/);
  assert.throws(() => sweep({ profile: p, path: [[0, 0, 0], [1, 0, 0]], scale: [1, 2, 3] }), /for each of the path's 2 points/);
  assert.throws(() => sweep({ profile: p, path: [[0, 0, 0], [1, 0, 0]], scale: -1 }), /zero or more/);
});
