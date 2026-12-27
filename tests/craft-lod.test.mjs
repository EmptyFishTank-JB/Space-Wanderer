// The racers' levels of detail on the card (the pinned item; src/vehicles/lod-plan.js): a middle level of about 40% made from the full one, part by part; each level's error against the full
// model kept in a table (checked here against the work); a level drawn only under half a pixel of it at the real picture's focal length, crossfaded by a dither before; the processor keeps its pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/vehicles/lod-plan.js';
import { CRAFT_LOD } from '../src/vehicles/lod-table.js';
import { CRAFT, isVehicle, vehicleMesh, triangleCount, modelOf, pickLod } from '../src/vehicles/model.js';

test('the middle level: about 40% of the full model, every part still its own, the table\'s cell', () => {
  for (const c of CRAFT) {
    if (!isVehicle(c.id)) continue;
    const full = triangleCount(c.id, 0), mid = triangleCount(c.id, 2), light = triangleCount(c.id, 1);
    assert.ok(mid > full * 0.33 && mid < full * 0.47 && mid > light, `${c.id}: ${full} / ${mid} / ${light}`);
    const parts0 = new Set(vehicleMesh(c.id, 0).map((p) => p.part)), parts2 = new Set(vehicleMesh(c.id, 2).map((p) => p.part));
    for (const p of parts2) assert.ok(parts0.has(p));
    const pv = vehicleMesh(c.id, 2).filter((p) => p.pv);
    assert.ok(pv.length > 0 || !vehicleMesh(c.id, 0).some((p) => p.pv), 'the pivots\' parts turn on the middle level too');
    assert.ok(CRAFT_LOD[c.id] && CRAFT_LOD[c.id].mid < CRAFT_LOD[c.id].light, c.id);
  }
});

test('the table is the work (one craft)', () => {
  const id = 'hover-racer', e = L.lodErrors(id, true), m = L.midRecords(modelOf(id));
  assert.ok(Math.abs(e[2] - CRAFT_LOD[id].mid) < 2e-4 && Math.abs(e[1] - CRAFT_LOD[id].light) < 2e-4, JSON.stringify(e));
  assert.ok(Math.abs(m.cell - CRAFT_LOD[id].cell) < 1e-9);
});

test('the plan: never a level past half a pixel of error, a dithered band before each switch, farther at a higher render scale', () => {
  const err = L.lodErrors('hover-racer'), order = L.LOD_ORDER;
  let last = 0;
  for (let d = 2; d < 3000; d *= 1.03) for (const focal of [277, 554]) {
    const p = L.craftPlan(err, d, focal), px = (lod) => (err[lod] * focal) / d;
    assert.ok(px(p.lod) < 0.5 + 1e-9, `${d} m: ${p.lod}`);
    if (p.other != null) { assert.equal(order.indexOf(p.other), order.indexOf(p.lod) + 1); assert.ok(px(p.other) < 0.5 && p.t >= 0 && p.t <= 1); }
    if (focal === 277) { assert.ok(order.indexOf(p.lod) >= order.indexOf(last) - 0 || d < 3); last = p.lod; }
  }
  const first = (focal) => { for (let d = 1; ; d *= 1.01) if (L.craftPlan(err, d, focal).lod !== 0) return d; };
  assert.ok(Math.abs(first(554) / first(277) - 2) < 0.05);
  assert.equal(pickLod(200, 1), 0, 'the processor keeps its own pair');
});
