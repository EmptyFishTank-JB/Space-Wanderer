// What holds the ocean station's pads up is solid too (oceanstation.js padSupports, oceanSolidAt): each pad's two trusses back to the hull, the brace under each, and its two legs down into
// the sea; the station's light model keeps the paint and lights from afar, and its level of detail switches at a distance a race course reaches (oceanLod). Added beside
// ocean-pads.test.mjs (which covers the slabs, the ring, the tower and the rig), not in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAD, RING, padAt, padSupports, oceanSolidAt, oceanLod, OCEAN_LOD } from '../src/flight/oceanstation.js';
import { oceanStationMesh } from '../src/flight/oceanmesh.js';

const at = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sups = padSupports();
/** The nearest point of the segment a-b to p, and how far. */
const nearest = (p, a, b) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / L2)), q = at(a, b, t);
  return { q, d: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) };
};

test('each pad has two trusses with a brace under each, and two legs, and they lie under the pad and clear of the open sea\'s craft route', () => {
  assert.equal(sups.length, PAD.angles.length);
  for (const { pad, beams, legs } of sups) {
    assert.equal(beams.length, 4, `pad ${pad}: two trusses and two braces`);
    assert.equal(legs.length, 2, `pad ${pad}: two legs`);
    const [px, py] = padAt(pad);
    for (const l of legs) {
      assert.ok(Math.hypot(l.x - px, l.y - py) < PAD.r * 0.6, `pad ${pad}'s leg stands under its slab`);
      assert.ok(l.z0 < -RING.drop && l.z1 === -3.2, 'from the slab\'s underside down below the hull\'s keel');
    }
  }
});

test('a truss, a brace and a leg are solid at their middle, a craft\'s size grows them sideways and down but never up, and clear air beside them is not', () => {
  for (const { pad, beams, legs } of sups) {
    for (const bm of [beams[0], beams[2]]) {
      const c = at(bm.a, bm.b, 0.3);
      assert.match(oceanSolidAt(c[0], c[1], c[2]), new RegExp(`pad ${pad}'s truss`), `pad ${pad} truss middle`);
      // the line of the truss, so a point to its side: perpendicular in the plane
      const dx = bm.b[0] - bm.a[0], dy = bm.b[1] - bm.a[1], l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l;
      assert.equal(oceanSolidAt(c[0] + nx * 1.4, c[1] + ny * 1.4, c[2]) !== null, true, 'inside its half width');
      assert.equal(oceanSolidAt(c[0] + nx * 2.2, c[1] + ny * 2.2, c[2]), null, 'beside it, clear');
      assert.ok(oceanSolidAt(c[0] + nx * 2.2, c[1] + ny * 2.2, c[2], 1) !== null, 'a craft 1 m big touches it from there');
      assert.equal(oceanSolidAt(c[0], c[1], c[2] + 2.5), null, 'above it, clear (a craft over a truss is above it)');
      assert.equal(oceanSolidAt(c[0], c[1], c[2] + 2.5, 5), null, 'its size grows it down, never up');
      assert.equal(oceanSolidAt(c[0], c[1], c[2] - 3), null, 'under the truss (and over its brace), clear');
      assert.ok(oceanSolidAt(c[0], c[1], c[2] - 3, 2) !== null, 'a craft 2 m big, under it, touches it');
    }
    for (const br of [beams[1], beams[3]]) { const c = at(br.a, br.b, 0.5); assert.match(oceanSolidAt(c[0], c[1], c[2]), /truss|the skirt|the ring/, `pad ${pad} brace middle (where it crosses the skirt, that is what is named)`); }
    for (const l of legs) {
      assert.match(oceanSolidAt(l.x, l.y, -25), new RegExp(`pad ${pad}'s leg`));
      assert.match(oceanSolidAt(l.x + l.r - 0.3, l.y, -25), /leg/, 'inside its radius');
      assert.equal(oceanSolidAt(l.x + l.r + 0.5, l.y, -25), null, 'beside it, clear');
      assert.equal(oceanSolidAt(l.x, l.y, l.z0 - 0.5), null, 'under its foot, clear');
      assert.ok(oceanSolidAt(l.x, l.y, l.z0 - 0.5, 1) !== null, 'a craft 1 m big under its foot touches it');
    }
  }
});

test('the numbers are the model\'s: the mesh\'s truss corners and leg columns lie inside the solid, at both levels of detail', () => {
  for (const lod of [0, 1]) {
    const mesh = oceanStationMesh(lod);
    let corners = 0, columns = 0;
    for (const { beams, legs } of sups) {
      for (const bm of beams) {
        for (const q of mesh) {
          if (q.kind !== 'ext' || q.pts.length !== 4) continue;
          if (!q.pts.every((p) => nearest(p, bm.a, bm.b).d < bm.half * 1.5)) continue;
          for (const p of q.pts) { // (a corner, moved 0.15 m in toward the beam's line: inside)
            const { q: c, d } = nearest(p, bm.a, bm.b), k = d > 0 ? 0.15 / d : 0;
            if (p[2] < -23 || p[0] * p[0] + p[1] * p[1] < 106 * 106) continue; // (the part inside the hull's wall is the ring's)
            const x = p[0] + (c[0] - p[0]) * k, y = p[1] + (c[1] - p[1]) * k, z = p[2] + (c[2] - p[2]) * k;
            assert.ok(oceanSolidAt(x, y, z) !== null, `lod ${lod}: a truss corner at ${p.map((v) => v.toFixed(1))}`); corners++;
          }
        }
      }
      for (const l of legs) {
        const col = mesh.filter((q) => q.pts.every((p) => Math.hypot(p[0] - l.x, p[1] - l.y) < l.r + 0.01 && p[2] >= l.z0 - 0.01 && p[2] <= l.z1 + 0.01));
        assert.ok(col.length >= 8, `lod ${lod}: the leg's column is in the model`);
        assert.ok(Math.min(...col.flatMap((q) => q.pts.map((p) => p[2]))) <= l.z0 + 0.01 && Math.max(...col.flatMap((q) => q.pts.map((p) => Math.hypot(p[0] - l.x, p[1] - l.y)))) > l.r - 0.01, 'its foot and its radius are the numbers\'');
        columns++;
      }
    }
    assert.ok(corners > 40 && columns === 8, `lod ${lod}: ${corners} truss corners and ${columns} legs checked`);
  }
});

test('the station\'s level of detail switches where a race course goes, with a hysteresis, and the light model keeps what shows from there', () => {
  assert.ok(OCEAN_LOD.far < 3 && OCEAN_LOD.near < OCEAN_LOD.far, 'much sooner than the 6 km it was');
  assert.equal(oceanLod(0.4), 0); assert.equal(oceanLod(OCEAN_LOD.far - 0.01), 0); assert.equal(oceanLod(OCEAN_LOD.far + 0.01), 1);
  assert.equal(oceanLod((OCEAN_LOD.far + OCEAN_LOD.near) / 2, 1), 1, 'between the two it stays as it was');
  assert.equal(oceanLod((OCEAN_LOD.far + OCEAN_LOD.near) / 2, 0), 0);
  assert.equal(oceanLod(OCEAN_LOD.near - 0.01, 1), 0);
  const m0 = oceanStationMesh(0), m1 = oceanStationMesh(1);
  assert.ok(m1.length < m0.length * 0.5, `${m1.length} polygons against ${m0.length}`);
  // no pop: the same colors and lamps that read from afar. Every color the whole model's big faces use is there, and the pads' lights, numbers and rings, the skirt's lamps
  const key = (q) => q.c.join(',');
  const big = (q) => { const xs = q.pts.map((p) => p[0]), ys = q.pts.map((p) => p[1]), zs = q.pts.map((p) => p[2]); return (Math.max(...xs) - Math.min(...xs)) + (Math.max(...ys) - Math.min(...ys)) + (Math.max(...zs) - Math.min(...zs)) > 30; };
  const colors1 = new Set(m1.map(key));
  for (const q of m0) if (big(q) && q.kind === 'ext' && !q.fine) assert.ok(colors1.has(key(q)), `a ${key(q)} face of the whole model has its color in the light one`);
  for (const tag of ['padlight', 'padring', 'beacon']) assert.equal(m1.filter((q) => q.tag === tag).length >= m0.filter((q) => q.tag === tag && !q.fine).length, true, `${tag} kept`);
  assert.equal(m1.filter((q) => q.tag === 'padlight').length, m0.filter((q) => q.tag === 'padlight').length);
  // the outline: the skirt's ring has the same sides
  const ring = (m) => m.filter((q) => q.pts.length === 4 && q.pts.every((p) => Math.abs(Math.hypot(p[0], p[1]) - RING.skirt) < 1e-6 || Math.abs(Math.hypot(p[0], p[1]) - RING.skirt) < 0.01)).length;
  assert.equal(ring(m1) > 0, true); assert.equal(ring(m1), ring(m0));
});
