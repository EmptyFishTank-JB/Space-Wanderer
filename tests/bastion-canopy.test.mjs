// The bastion's canopy style (bastion.js): four pillars straight up from the frame, a cover over the opening on them,
// and the way in under it clear: a ship comes in between the pillars and down through the iris.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bastionMesh, BASTION_KINDS } from '../src/flight/bastion.js';

for (const size of ['outpost', 'base']) {
  test(`${size}: the cover over the opening, the way in under it clear`, () => {
    const B = BASTION_KINDS[size], M = bastionMesh(1, size, 'canopy'), r = (p) => Math.hypot(p[0], p[1]);
    const z0 = B.frameZ + B.frameH, cz = z0 + B.gap, opening = (B.frameR - B.frameW) * Math.cos(Math.PI / 8);
    // (the cover: its underside spans the whole opening)
    const under = M.find((p) => p.n && p.n[2] < -0.99 && p.pts.every((q) => Math.abs(q[2] - cz) < 0.01));
    assert.ok(under && Math.min(...under.pts.map(r)) > opening, 'the canopy covers the opening');
    // (between the frame and the cover, over the opening: nothing; the pillars stand outside it, straight up)
    const inGap = M.filter((p) => p.pts.some((q) => q[2] > z0 + 1 && q[2] < cz - 1));
    assert.ok(inGap.length > 0);
    for (const p of inGap) for (const q of p.pts) assert.ok(r(q) > opening, `clear over the opening: ${r(q).toFixed(1)} m out`);
    const pillar = inGap.filter((p) => p.n && Math.abs(p.n[2]) < 1e-6);
    assert.ok(pillar.length >= 16 && pillar.every((p) => Math.abs(p.pts[0][0] - p.pts[3][0]) < 1e-6 && Math.abs(p.pts[0][1] - p.pts[3][1]) < 1e-6), 'pillars straight up');
    assert.ok(cz - z0 >= B.gap, 'room for a ship');
  });
}

test('the spire style unchanged by default', () => {
  assert.equal(bastionMesh(0, 'outpost'), bastionMesh(0, 'outpost', 'spire'));
  assert.notEqual(bastionMesh(0, 'outpost', 'canopy'), bastionMesh(0, 'outpost'));
});
