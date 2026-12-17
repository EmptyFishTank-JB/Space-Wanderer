// The four hulls from the Blender session (talon, outrigger, eleven, pill): they load and draw in both levels of detail, their skid groups move,
// their handling is in range and none is strictly best, and the board offers them and the rivals' mix includes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CRAFT, craftId, modelOf, gearOf, gearPose, gearPoint, vehicleMesh, craftSpec, triangleCount, CHASE_LIFT } from '../src/vehicles/model.js';
import { HANDLING, handlingOf, craftBars, topSpeed } from '../src/flight/speeder.js';
import { CRAFT_INFO, craftRows } from '../src/flight/racinghub.js';
import { rivalCraft } from '../src/flight/race.js';

const NEW = ['hover-talon', 'hover-outrigger', 'hover-eleven', 'hover-pill'], OLD = ['placeholder', 'hover-racer', 'hover-saucer', 'hover-sphere'];

test('the four load, with a spec, a chase lift and a mesh in both levels of detail', () => {
  for (const id of NEW) {
    assert.ok(CRAFT.some((c) => c.id === id), id);
    assert.equal(craftId(id), id); assert.equal(craftId(id.replace('hover-', '')), id);
    const M = modelOf(id), s = craftSpec(id);
    assert.ok(M && s && s.length > 8 && s.radius > 1, id);
    assert.ok(CHASE_LIFT[id], `${id}: a chase lift`);
    const full = triangleCount(id, 0), light = triangleCount(id, 1);
    assert.ok(full > 10000 && light > 1000 && light < full / 3, `${id}: ${full} / ${light}`);
  }
});

test('the skid groups move: down at t = 0, drawn up at t = 1, in every group of every craft', () => {
  for (const id of NEW) {
    const g = gearOf(id);
    assert.ok(g && g.parts.length >= 6, id);
    for (const part of g.parts) {
      const T0 = gearPose(part, 0), T1 = gearPose(part, 1), names = new Set(part.parts);
      const pts = vehicleMesh(id, 0).filter((q) => names.has(q.part)).flatMap((q) => q.pts).slice(0, 40);
      assert.ok(pts.length, `${id}: ${part.parts[0]} has polygons`);
      const moved = pts.some((p) => { const a = gearPoint(T0, p), b = gearPoint(T1, p); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.05; });
      assert.ok(moved, `${id}: ${part.parts[0]} moves`);
    }
  }
});

test('the handling is in range, each craft differs from the old ones, and none is strictly best', () => {
  const ids = [...OLD, ...NEW], bars = Object.fromEntries(ids.map((id) => { const b = craftBars(id); return [id, [b.speed, b.accel, b.handling, b.boost]]; })); // (the four bars where more is better: the weight bar is not)
  for (const id of NEW) {
    const m = HANDLING[id];
    assert.ok(m, id);
    for (const [k, v] of Object.entries(m)) assert.ok(v >= 0.3 && v <= 2.4, `${id}.${k} = ${v}`);
    assert.ok(m.top >= 0.97 && m.top <= 1.08, `${id}: top speed within a few percent`);
    assert.ok(handlingOf(id).mass > 0 && Number.isFinite(topSpeed(false, id)), id);
    // (not strictly best: some other craft beats it in at least one bar, and it beats another in some bar)
    const b = bars[id];
    assert.ok(ids.some((o) => o !== id && bars[o].some((v, i) => v > b[i])), `${id} is not the best in everything`);
    assert.ok(ids.some((o) => o !== id && bars[o].some((v, i) => v < b[i])), `${id} is not the worst in everything`);
  }
  // (the characters)
  const H = (id) => handlingOf(id), top = Object.fromEntries(ids.map((id) => [id, topSpeed(false, id)]));
  assert.ok(top['hover-outrigger'] === Math.max(...Object.values(top)), 'the Outrigger has the top speed');
  assert.ok(H('hover-outrigger').mass > H('hover-racer').mass && H('hover-outrigger').turn < H('hover-racer').turn, 'heavy and slow to turn');
  assert.ok(H('hover-talon').turn < H('placeholder').turn && H('hover-talon').grip > H('hover-racer').grip, 'precise, a wide turn');
  assert.ok(H('hover-eleven').grip === Math.max(...ids.map((id) => H(id).grip)) || H('hover-eleven').grip > H('hover-saucer').grip, 'good grip');
  assert.ok(H('hover-pill').mass === Math.max(...ids.map((id) => H(id).mass)) && H('hover-pill').thrust < H('hover-racer').thrust, 'the Pill is the heaviest and slow off the line');
  assert.ok(H('hover-pill').knockLoss < H('hover-racer').knockLoss, 'it keeps its speed in a knock');
});

test('the board offers them with a blurb, and the rivals\' mix includes them', () => {
  for (const id of NEW) assert.ok(CRAFT_INFO[id] && CRAFT_INFO[id].blurb.length > 30 && CRAFT_INFO[id].blurb.length < 140, id);
  const rows = craftRows({ raceCraft: 'hover-talon' }), got = rows.map((r) => r.id);
  for (const id of NEW) assert.ok(got.includes(id), `${id} on the board`);
  assert.equal(rows.find((r) => r.selected).id, 'hover-talon');
  const seen = new Set();
  for (let seed = 0; seed < 6; seed++) for (let i = 0; i < 8; i++) seen.add(rivalCraft(i, 'hover-racer', `s${seed}`));
  for (const id of NEW) assert.ok(seen.has(id), `${id} among the rivals`);
  assert.deepEqual([0, 1, 2].map((i) => rivalCraft(i, 'placeholder', 1)), ['placeholder', 'placeholder', 'placeholder']);
});
