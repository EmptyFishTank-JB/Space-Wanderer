// The Keel Gallery's finishes (walk/keel.js): every face of it resolves to a texture with texels laid on it, and none is
// wound away from the hall (a solid's faces are culled from behind, so one wound the wrong way is drawn without its
// finish: it isn't drawn at all, and the glass's white shows where the end walls and the lifts' doors should be).
import test from 'node:test';
import assert from 'node:assert/strict';
import { keelLayout, KEEL, LIFTS } from '../src/walk/keel.js';

const L = keelLayout({ id: 'huygens', name: 'Huygens Carrier' }, 3, { crew: [] });
const polys = L.mesh.polys;

test('every face of the gallery has a texture and texels (a finish of its own, not the fallback)', () => {
  assert.ok(polys.length > 600);
  for (const p of polys) {
    const at = `${p.name} at ${p.mid.map((v) => v.toFixed(2))}`;
    assert.ok(p.tex && p.tex.data && p.tex.data.length === p.tex.w * p.tex.h && p.tex.w > 0, `${at}: no texture`);
    assert.ok(p.uv && p.uv.length === p.pts.length && p.uv.every((q) => q.length === 2 && q.every(Number.isFinite)), `${at}: no texels laid on it`);
    assert.ok(p.c && p.c.length === 3, `${at}: no average color`);
  }
});

test('the end walls, the lifts\' doors and signs, the boards and the core\'s doors face into the hall', () => {
  const faces = (re) => polys.filter((p) => re.test(p.name));
  const into = (p, d) => p.n && p.n[0] * d[0] + p.n[1] * d[1] > 0.99;
  // the end walls and what's on them: at x < 0 they face +x, at x > 0 they face -x
  for (const p of polys.filter((q) => Math.abs(q.mid[0]) > KEEL.hx - 0.1 && /end wall|Departures|^PAD [1245]$/.test(q.name))) assert.ok(into(p, [-Math.sign(p.mid[0]), 0]), `${p.name} at ${p.mid}: turned from the hall`);
  assert.ok(faces(/end wall/).length >= 14 && faces(/Departures/).length === 2);
  // each lift's door faces the way its opening does
  for (const Lf of LIFTS) {
    const g = polys.find((p) => p.name === `Lift: pad ${Lf.pad}` && p.tex && Math.abs(p.mid[2] - 1.3) < 1e-6);
    assert.ok(g && into(g, Lf.n), `the door of pad ${Lf.pad}'s lift faces the hall`);
    const s = polys.find((p) => p.name === `PAD ${Lf.pad}`);
    assert.ok(s && into(s, Lf.n), `the sign of pad ${Lf.pad}`);
  }
  // the core's crew board faces +y (the hall's far side from the pad 3 door)
  const b = polys.find((p) => p.name === 'Crew board');
  assert.ok(b && b.n[1] > 0.99);
});
