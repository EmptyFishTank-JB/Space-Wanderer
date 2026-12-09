// The editor page's own pure pieces (src/editor/ui/): its views' projection and picking rays, the gizmos' handles and
// drags, the drafts kept in the browser (over a stand-in storage, and with none), the one undo over the design's and
// the library's histories, and the design drawn by the game's rasterizer with its finishes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/editor/ui/camera.js';
import { handles, hitHandle, axisParam, planeHit, ringDrag, ringAngle, stretchFactor } from '../src/editor/ui/gizmo.js';
import { createStore, fileName } from '../src/editor/ui/drafts.js';
import { createUndo } from '../src/editor/ui/undo.js';
import { finishCache, buildPolys, drawPolys, pickPoly, depthRuns } from '../src/editor/ui/render.js';
import * as E from '../src/editor/index.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const nearv = (a, b, tol = 1e-9) => a.forEach((v, i) => near(v, b[i], tol));

test("the views look as the game does: from astern starboard is on the right; the flat views' fixed bases", () => {
  const cam = C.makeCamera('persp');
  cam.yaw = Math.PI; cam.pitch = 0; cam.target = [0, 0, 0]; cam.dist = 10; // the eye astern, looking fore
  const B = C.basis(cam, 180);
  nearv(B.f, [1, 0, 0]); nearv(B.r, [0, -1, 0]); nearv(B.u, [0, 0, 1]); // (edited: the frame's right-handed now, +Y north, so starboard's -Y)
  near(B.focal, C.GAME_FOCAL);
  const p = C.project(B, [0, -1, 0], 320, 180); // (edited: starboard's -Y now)
  assert.ok(p.x > 160, 'starboard to the right');
  for (const k of ['top', 'front', 'side']) {
    const F = C.FLAT[k];
    nearv(E.vec.cross(F.r, F.f), F.u, 1e-12); // (edited: u = r × f in the right-handed frame)
  }
  // seen from above with fore to the right, starboard is down the picture
  const T = C.basis(C.makeCamera('top'), 180), q = C.project(T, [0, -1, 0], 320, 180); // (edited: starboard's -Y now)
  assert.ok(q.y > 90 && Math.abs(q.x - 160) < 1e-6);
  const e = C.project(T, [1, 1, 0], 320, 180); assert.ok(e.x > 160 && e.y < 90, 'east to the right, north up'); // (added: the user's upper right quadrant)
});

test('a pixel’s ray passes back through the point projected there; panning keeps the point under the mouse', () => {
  for (const kind of C.VIEW_KINDS) {
    const cam = C.makeCamera(kind);
    cam.target = [1, -2, 0.5];
    const B = C.basis(cam, 400), P = [2.3, -1.1, 1.7], s = C.project(B, P, 640, 400), r = C.ray(B, s.x, s.y, 640, 400);
    const t = E.vec.dot(E.vec.sub(P, r.origin), r.dir), Q = E.vec.add(r.origin, E.vec.scale(r.dir, t));
    near(E.vec.dist(P, Q), 0, 1e-6);
  }
  const cam = C.makeCamera('top'), h = 400, w = 640;
  const before = C.project(C.basis(cam, h), [3, 2, 0], w, h);
  C.pan(cam, 25, -10, h);
  const after = C.project(C.basis(cam, h), [3, 2, 0], w, h);
  near(after.x - before.x, 25, 1e-6); near(after.y - before.y, -10, 1e-6);
  // zoomed about the mouse, the point under it stays
  const m = C.project(C.basis(cam, h), [3, 2, 0], w, h);
  C.zoom(cam, 0.5, m.x, m.y, w, h);
  const z = C.project(C.basis(cam, h), [3, 2, 0], w, h);
  near(z.x, m.x, 1e-6); near(z.y, m.y, 1e-6);
});

test('framing fits the bounds; the orbit stops short of looking straight down', () => {
  const cam = C.makeCamera('persp');
  C.frame(cam, { min: [-5, -1, -1], max: [5, 1, 1] }, 800, 500);
  nearv(cam.target, [0, 0, 0]);
  const B = C.basis(cam, 500);
  for (const c of [[-5, -1, -1], [5, 1, 1], [5, -1, 1], [-5, 1, -1]]) { const p = C.project(B, c, 800, 500); assert.ok(p && p.x > 0 && p.x < 800 && p.y > 0 && p.y < 500); }
  C.orbit(cam, 0, 10000);
  assert.ok(cam.pitch < Math.PI / 2);
  const flat = C.makeCamera('front');
  C.frame(flat, { min: [-5, -1, -1], max: [5, 1, 1] }, 800, 500);
  assert.ok(flat.span > 2);
});

test("the move gizmo's arrows follow the space's axes and a drag along one reads how far the mouse went", () => {
  const cam = C.makeCamera('persp'), B = C.basis(cam, 600);
  const o = [0, 0, 0], axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const hs = handles(B, 900, 600, o, axes, 'move');
  assert.deepEqual(hs.map((h) => h.id).sort(), ['free', 'x', 'y', 'z']);
  const x = hs.find((h) => h.id === 'x'), hit = hitHandle(hs, x.at[0], x.at[1]);
  assert.equal(hit.id, 'x');
  // the mouse on the axis 2 m along: the parameter is 2
  const s = C.project(B, [2, 0, 0], 900, 600), r = C.ray(B, s.x, s.y, 900, 600);
  near(axisParam(o, [1, 0, 0], r), 2, 1e-6);
  const p = planeHit([0, 0, 0], [0, 0, 1], r);
  nearv(p, [2, 0, 0], 1e-6);
  // an axis seen end on gets no arrow
  const top = C.basis(C.makeCamera('top'), 600);
  assert.ok(!handles(top, 900, 600, o, axes, 'move').some((h) => h.id === 'z'));
});

test('a ring dragged the way a positive turn moves its point turns it positively; a handle pulled out scales up', () => {
  const cam = C.makeCamera('persp'), B = C.basis(cam, 600), o = [0, 0, 0];
  const hs = handles(B, 900, 600, o, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], 'rotate');
  const ring = hs.find((h) => h.id === 'z');
  const d = ringDrag(B, 900, 600, ring, 0, o);
  near(Math.hypot(...d.tangent), 1, 1e-9);
  // the grabbed point is +X·R; a positive turn about Z takes it toward +Y
  const a = C.project(B, ring.world[0], 900, 600), b = C.project(B, E.vec.add(ring.world[0], [0, 0.01, 0]), 900, 600);
  const along = (b.x - a.x) * d.tangent[0] + (b.y - a.y) * d.tangent[1];
  assert.ok(along > 0);
  assert.ok(ringAngle(d, d.tangent[0] * d.radiusPx, d.tangent[1] * d.radiusPx) > 57 && ringAngle(d, d.tangent[0] * d.radiusPx, d.tangent[1] * d.radiusPx) < 58);
  const sh = handles(B, 900, 600, o, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], 'scale'), sx = sh.find((h) => h.id === 'x');
  const v = [sx.pts[1][0] - sx.pts[0][0], sx.pts[1][1] - sx.pts[0][1]];
  near(stretchFactor(sx, v[0], v[1]), 2, 1e-9);
  assert.ok(stretchFactor(sh.find((h) => h.id === 'uniform'), 30, -30) > 1);
});

test('drafts: several by name, the one open last, the library and settings; kept in memory without storage', () => {
  const mem = new Map(), storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const s = createStore(storage);
  assert.equal(s.persistent, true);
  const a = s.newId(1000), b = s.newId(2000);
  s.write(a, 'A text', { name: 'Hauler', parts: 3, now: 1000 });
  s.write(b, 'B text', { name: 'Tug', parts: 1, now: 2000 });
  s.setCurrent(b);
  assert.deepEqual(s.list().map((d) => d.name), ['Tug', 'Hauler']);
  assert.equal(s.read(a), 'A text');
  assert.equal(createStore(storage).current(), b, 'kept across a reload');
  s.remove(b);
  assert.deepEqual(s.list().map((d) => d.id), [a]);
  assert.equal(s.current(), null);
  s.writeLibrary('{"kind":"texture-library"}');
  assert.equal(createStore(storage).readLibrary(), '{"kind":"texture-library"}');
  s.writePrefs({ snapStep: 0.25 });
  assert.deepEqual(createStore(storage).readPrefs(), { snapStep: 0.25 });
  // a storage that refuses: kept for the session, said so
  const full = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
  const f = createStore(full);
  assert.equal(f.write('x', 'X', { name: 'X' }), false);
  assert.equal(f.persistent, false);
  assert.equal(f.read('x'), 'X');
  const none = createStore(null);
  none.write('y', 'Y', { name: 'Y' });
  assert.equal(none.read('y'), 'Y');
  assert.equal(none.persistent, false);
  assert.equal(fileName('My Hull: Mk II', '.json'), 'my-hull-mk-ii.json');
});

test("one undo over the design's and the library's histories, in the order the edits were made", () => {
  const d = E.design.createDesign(), lib = E.textures.createLibrary();
  const u = createUndo({ design: E.history.createHistory(d), library: E.history.createHistory(lib) });
  u.edit('design', 'Add box', (x) => E.design.addPrimitive(x, 'box'));
  u.edit('library', 'New finish', (L) => E.textures.addFinish(L, 'paint', E.textures.newFinish()));
  u.edit('design', 'Add wedge', (x) => E.design.addPrimitive(x, 'wedge'));
  assert.equal(u.undoLabel(), 'Add wedge');
  assert.equal(u.undo(), 'design'); assert.equal(d.objects.length, 1);
  assert.equal(u.undo(), 'library'); assert.ok(!lib.finishes.paint);
  assert.equal(u.redo(), 'library'); assert.ok(lib.finishes.paint);
  // a refusal leaves no step; a drag is one
  u.edit('design', 'Refused', () => ({ ok: false, reason: 'no' }));
  assert.equal(u.undoLabel(), 'New finish');
  u.begin('design', 'Move');
  E.transform.moveObjects(d, [d.objects[0].id], [1, 0, 0]);
  E.transform.moveObjects(d, [d.objects[0].id], [1, 0, 0]);
  assert.equal(u.end(), true);
  assert.equal(u.undoLabel(), 'Move');
  u.undo();
  nearv(d.objects[0].transform.position, [0, 0, 0]);
  assert.equal(u.canRedo(), true);
});

test("the design drawn by the game's rasterizer with its finishes; a ray picks its front face; hidden lines found", () => {
  const d = E.design.createDesign();
  E.textures.addFinish(d, 'red', E.textures.newFinish({ color: '#ff0000' }));
  const id = E.design.addPrimitive(d, 'box', { size: [2, 2, 2] }, { finish: 'red' });
  const polys = buildPolys(d, d.finishes, finishCache());
  assert.equal(polys.length, 6);
  assert.ok(polys.every((p) => p.kind === 'ext' && p.uv && p.n));
  const cam = C.makeCamera('persp');
  cam.yaw = Math.PI; cam.pitch = 0; cam.dist = 8; // looking fore at its back face
  const B = C.basis(cam, 120), pic = drawPolys(polys, B, 200, 120, { key: 'test' });
  const at = (x, y) => [...pic.bytes.slice((y * 200 + x) * 4, (y * 200 + x) * 4 + 4)];
  const mid = at(100, 60);
  assert.ok(mid[3] === 255 && mid[0] > 60 && mid[1] < 20 && mid[2] < 20, `red in the middle: ${mid}`);
  assert.equal(at(2, 2)[3], 0, 'clear where nothing is');
  const hit = pickPoly(polys, C.ray(B, 100, 60, 200, 120));
  assert.equal(hit.poly.object, id);
  nearv(hit.poly.n, [-1, 0, 0]);
  near(hit.point[0], -1, 1e-9);
  // the box's far edge is hidden, its near one shows
  const far = depthRuns(B, pic, 1, [1, -1, 1], [1, 1, 1], 200, 120), close = depthRuns(B, pic, 1, [-1, -1, 1], [-1, 1, 1], 200, 120);
  assert.ok(far.every((r) => !r[4]), 'the far edge is behind the box');
  assert.ok(close.some((r) => r[4]), 'the near edge shows');
  // a glowing finish is a lamp, a see-through one glass, as the game draws them
  E.textures.addFinish(d, 'lamp', E.textures.newFinish({ color: '#ffffff', emissive: 1 }));
  E.textures.addFinish(d, 'pane', E.textures.newFinish({ color: '#88aacc', alpha: 0.4 }));
  E.design.setFaceFinish(d, id, [0], 'lamp');
  E.design.setFaceFinish(d, id, [1], 'pane');
  const kinds = buildPolys(d, d.finishes, finishCache()).map((p) => p.kind);
  assert.equal(kinds[0], 'lamp'); assert.equal(kinds[1], 'glass');
});

test('a face that is not convex is drawn in convex pieces, its finish laid on each as the export writes it', () => {
  const d = E.design.createDesign();
  E.design.addPrimitive(d, 'prism', { outline: [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]], height: 1 });
  const polys = buildPolys(d, d.finishes, finishCache());
  const caps = polys.filter((p) => Math.abs(p.ln[2]) > 0.99);
  assert.ok(caps.length >= 4, 'each L-shaped cap in two or more convex pieces');
  const area = caps.reduce((s, p) => s + E.mesh.faceArea(p.pts, p.pts.map((_, i) => i)), 0);
  near(area, 6, 1e-9);
});

// (added after the page was checked in a browser: the middle handle was being taken for an axis starting there)
test("a gizmo's middle handle wins over the axes that start there", () => {
  const B = C.basis(C.makeCamera('persp'), 600), axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const [tool, id] of [['move', 'free'], ['scale', 'uniform']]) {
    const hs = handles(B, 900, 600, [0, 0, 0], axes, tool), mid = hs.find((q) => q.id === id);
    assert.equal(hitHandle(hs, mid.at[0] + 2, mid.at[1] - 2).id, id);
  }
});
