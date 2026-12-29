// tools/glb-pack.mjs: a plain export packed (positions quantized, buffers meshopt-compressed) reads back as the same set: its faces, its hierarchy and
// moving parts, its instances, markers, lights, collision and the scene's `up`; and smaller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packGlb } from '../tools/glb-pack.mjs';
import { make, boxPrim, placed, yawR, bakeGlb } from './glb-fixtures.mjs';

test('a packed file is the same set, smaller', async () => {
  const up = 'z';
  const src = await make((w) => {
    const m = w.material({ name: 'paint', base: [0.5, 0.4, 0.3, 1], metallic: 0.3, roughness: 0.6 }), glow = w.material({ name: 'lamp', base: [1, 1, 1, 1], emissive: [1, 0.8, 0.5], strength: 3 });
    const kit = w.mesh('kit_light', [{ ...boxPrim([0, 0, 0], [0.3, 0.1, 0.05], up), mat: glow }]);
    const hatch = w.node({ name: 'pad_1_hatch_L', mesh: w.mesh('hatch', [{ ...boxPrim([2, 0, 0], [2, 4, 0.1], up), mat: m }]), ...placed(up, yawR(0.3), [0, 0, 0.5]) });
    const lift = w.node({ name: 'pad_1_lift', mesh: w.mesh('lift', [{ ...boxPrim([0, 0, -0.5], [6, 6, 0.5], up), mat: m }]), ...placed(up, yawR(0), [40, 10, -3]), children: [hatch] });
    const t = [], r = [];
    for (let i = 0; i < 30; i++) { t.push([i, 0, 3]); r.push([0, 0, 0, 1]); }
    return [w.node({ name: 'hull', mesh: w.mesh('hull', [{ ...boxPrim([0, 0, 0], [50, 20, 5], up, 8), mat: m }]) }), lift,
      w.node({ name: 'lights', mesh: kit, instances: { t, r } }), w.node({ name: 'kit_light.001', mesh: kit, ...placed(up, yawR(1), [5, 5, 5]) }),
      w.node({ name: 'land_1', ...placed(up, yawR(Math.PI / 2), [40, 10, 0.5]) }), w.node({ name: 'lamp_1', ...placed(up, yawR(0), [0, 0, 20]), light: { type: 'point', color: [1, 1, 1], intensity: 50 } }),
      w.node({ name: 'col_hull', mesh: w.mesh('c', [{ ...boxPrim([0, 0, 0], [50, 20, 5], up), mat: m }]), extras: { note: 'kept' } })];
  }, { sceneExtras: { up: 'Z' } });
  const packed = await packGlb(src.bytes), again = await bakeGlb(packed.outBytes);
  const A = src.asset, B = again.asset;
  assert.ok(packed.outBytes.byteLength < src.bytes.byteLength, `${packed.outBytes.byteLength} < ${src.bytes.byteLength}`);
  assert.equal(B.up, 'z', 'the scene\'s up kept');
  assert.equal(B.stats.meshoptViews > 0, true);
  for (const k of ['staticTris', 'drawnTris', 'instances', 'parts', 'markers', 'collision', 'records']) assert.equal(B.stats[k], A.stats[k], k);
  const near = (a, b, e = 2e-3) => a.every((v, i) => Math.abs(v - b[i]) < e);
  assert.ok(near(B.lo, A.lo) && near(B.hi, A.hi), `${B.lo} ${A.lo}`);
  for (const m of A.markers) { const n = B.markers.find((q) => q.name === m.name); assert.ok(n && near(n.p, m.p) && near(n.f, m.f), m.name); }
  assert.equal(B.markers.find((q) => q.name === 'lamp_1').light.intensity, 50);
  const hatch = B.parts.find((p) => p.base === 'pad_1_hatch_L');
  assert.equal(hatch.parent, 'pad_1_lift');
  const h0 = A.parts.find((p) => p.base === 'pad_1_hatch_L');
  assert.ok(near(hatch.t, h0.t) && near(hatch.R, h0.R) && Math.abs(hatch.s - h0.s) < 1e-6, `${JSON.stringify([hatch.t, hatch.R, hatch.s])} ${JSON.stringify([h0.t, h0.R, h0.s])}`);
  assert.deepEqual(B.collision[0].extras, { note: 'kept' });
  assert.equal(B.materials.find((m) => m.name === 'lamp').kind, 'lamp');
});
