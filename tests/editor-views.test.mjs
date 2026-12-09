// The editor page's views of a design brought in from a proposal (src/editor/ui/render.js): the rooms it keeps, built
// as the game builds them and seen from inside only; the cut that hides everything past a plane (the deck view's,
// and one along any axis), its outline, a hull's inside shown; and the drafts kept in the browser when one is too big
// for what the storage has left (src/editor/ui/drafts.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/editor/ui/camera.js';
import { finishCache, buildPolys, drawPolys, pickPoly, roomPolys, cutPolys } from '../src/editor/ui/render.js';
import { createStore } from '../src/editor/ui/drafts.js';
import * as E from '../src/editor/index.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const area = (pts) => E.mesh.faceArea(pts, pts.map((_, i) => i));

test('a cut takes away what lies past its plane, clips what crosses it (its texels with it), and opens what it cuts', () => {
  const d = E.design.createDesign();
  const id = E.design.addPrimitive(d, 'box', { size: [2, 2, 2] });
  const polys = buildPolys(d, d.finishes, finishCache());
  assert.ok(polys.every((p) => p.n), 'a closed box is drawn one side only');
  const { polys: cut, section } = cutPolys(polys, { axis: 'z', at: 0.5, flip: false });
  // the top gone, the four sides clipped at z 0.5, the bottom whole
  assert.equal(cut.length, 5);
  assert.ok(cut.every((p) => p.pts.every((q) => q[2] <= 0.5 + 1e-12)));
  near(cut.reduce((s, p) => s + area(p.pts), 0), 4 + 4 * 2 * 1.5, 1e-9);
  // the cut opens the box: its faces seen from inside too
  assert.ok(cut.every((p) => p.n === null));
  // its outline: one segment across each side, on the plane, a square 2 m on a side
  assert.equal(section.length, 4);
  assert.ok(section.every(([a, b]) => a[2] === 0.5 && b[2] === 0.5));
  near(section.reduce((s, [a, b]) => s + E.vec.dist(a, b), 0), 8, 1e-9);
  // a texel laid on a clipped side is where it was on the whole one (uv along the edge, linear)
  const side = polys.find((p) => Math.abs(p.ln[0] - 1) < 1e-9), cs = cut.find((p) => Math.abs(p.ln[0] - 1) < 1e-9);
  const uvAt = (P, z) => { const i = P.pts.findIndex((q) => Math.abs(q[2] - z) < 1e-9 && q[1] > 0.99); return P.uv[i]; };
  const u0 = uvAt(side, -1), u1 = uvAt(side, 1), um = uvAt(cs, 0.5);
  near(um[0], u0[0] + (u1[0] - u0[0]) * 0.75, 1e-9); near(um[1], u0[1] + (u1[1] - u0[1]) * 0.75, 1e-9);
  // flipped: the bottom part hidden; along X: the fore half
  assert.ok(cutPolys(polys, { axis: 'z', at: 0.5, flip: true }).polys.every((p) => p.pts.every((q) => q[2] >= 0.5 - 1e-12)));
  assert.ok(cutPolys(polys, { axis: 'x', at: 0, flip: false }).polys.every((p) => p.pts.every((q) => q[0] <= 1e-12)));
  // a part below the cut keeps its faces one-sided; nothing left when all of it is past the plane
  const low = cutPolys(polys, { axis: 'z', at: 5, flip: false });
  assert.ok(low.polys.every((p) => p.n) && low.polys.length === 6 && !low.section.length);
  assert.equal(cutPolys(polys, { axis: 'z', at: -5, flip: false }).polys.length, 0);
  // picked through the cut: the ray from above meets the inside of the bottom, not the top that's gone
  const cam = C.makeCamera('top');
  const B = C.basis(cam, 200), hit = pickPoly(cut, C.ray(B, 160, 100, 320, 200));
  assert.equal(hit.poly.object, id);
  near(hit.point[2], -1, 1e-9);
});

test("a proposal's rooms drawn as the game builds them, each face turned into its room: from outside, its inside shows", () => {
  const g = JSON.parse(fs.readFileSync(new URL('../proposals/codex-editor-assets/catalog-assets/srv-bay/geometry.json', import.meta.url), 'utf8'));
  const m = fs.readFileSync(new URL('../proposals/codex-editor-assets/catalog-assets/srv-bay/materials.json', import.meta.url), 'utf8');
  const { design } = E.proposal.importProposal(g, { materials: m });
  const faces = E.proposal.roomFaces(design), cache = finishCache(), rooms = roomPolys(faces, design.finishes, cache);
  assert.ok(rooms.length > 10);
  assert.ok(rooms.every((p) => p.object === null && p.room === 'rover-bay' && p.n), 'reference faces, not parts; one-sided');
  // each faces into the room
  const c = faces[0].center;
  for (const p of rooms) assert.ok(E.vec.dot(p.n, E.vec.sub(c, p.pts[0])) >= -1e-9);
  // drawn from outside, above and to one side: the floor shows through where the near wall and the overhead are
  const parts = buildPolys(design, design.finishes, cache), all = [...parts, ...rooms];
  const cam = C.makeCamera('persp');
  C.frame(cam, E.scene.sceneBounds(design), 320, 200);
  cam.dist *= 1.4;
  const B = C.basis(cam, 200);
  drawPolys(all, B, 320, 200, { key: 'rooms' });
  const hit = pickPoly(all, C.ray(B, 160, 100, 320, 200));
  assert.ok(hit && hit.poly.object !== null, 'the rover in the middle of the bay is seen through its walls');
  // a cut keeps rooms one-sided (they are already seen from inside), and cuts their walls
  const cut = cutPolys(all, { axis: 'z', at: 1.5, flip: false });
  assert.ok(cut.polys.filter((p) => p.room).every((p) => p.n && p.pts.every((q) => q[2] <= 1.5 + 1e-9)));
});

test('a draft too big for what the storage has left is said to be, the storage goes on keeping the rest, the others untouched', () => {
  // a storage with a quota, as the browser's is
  const QUOTA = 2000, mem = new Map();
  const used = () => [...mem].reduce((n, [k, v]) => n + k.length + v.length, 0);
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { const was = mem.get(k); mem.delete(k); if (used() + k.length + String(v).length > QUOTA) { if (was !== undefined) mem.set(k, was); throw new Error('QuotaExceededError'); } mem.set(k, String(v)); },
    removeItem: (k) => mem.delete(k),
    get length() { return mem.size; },
    key: (i) => [...mem.keys()][i] ?? null,
  };
  const s = createStore(storage);
  assert.equal(s.write('a', 'A'.repeat(300), { name: 'Small one', now: 1 }), true);
  assert.equal(s.write('b', 'B'.repeat(5000), { name: 'Big one', now: 2 }), false);
  assert.equal(s.tooBig('b'), true);
  assert.equal(s.persistent, true, 'the storage still keeps what fits');
  // the small one untouched; the big one kept for this page, listed while it has it
  assert.equal(storage.getItem('space-wanderer.editor.draft.a'), 'A'.repeat(300));
  assert.equal(s.read('b'), 'B'.repeat(5000));
  assert.deepEqual(s.list().map((d) => d.name), ['Big one', 'Small one']);
  // another small one still goes in
  assert.equal(s.write('c', 'C'.repeat(200), { name: 'Another', now: 3 }), true);
  assert.ok(s.used() > 500 && s.used() <= QUOTA);
  // after a reload, the big one (never kept) is gone from the list; the others there
  assert.deepEqual(createStore(storage).list().map((d) => d.name), ['Another', 'Small one']);
  // a draft that grew too big: its older copy kept and marked older, the newer read in this page
  assert.equal(s.write('a', 'A'.repeat(4000), { name: 'Small one, grown', now: 4 }), false);
  assert.equal(s.tooBig('a'), true);
  assert.equal(s.read('a'), 'A'.repeat(4000));
  const again = createStore(storage), entry = again.list().find((d) => d.id === 'a');
  assert.ok(entry.older && entry.name === 'Small one');
  assert.equal(again.read('a'), 'A'.repeat(300));
  // fitting again, it's kept and no longer too big
  assert.equal(s.write('a', 'A'.repeat(100), { name: 'Small one', now: 5 }), true);
  assert.equal(s.tooBig('a'), false);
});
