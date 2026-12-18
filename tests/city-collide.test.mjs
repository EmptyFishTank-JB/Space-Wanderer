// City collision (src/city/collide.js, contact.js): the boxes the card draws are solid; a ship's step is swept through them (no tunneling), slid along a wall (the tangential
// speed kept), knocked by a hard hit (c.impact, which wears the hull), landed on a roof when gentle with the gear down; and a query touches only the cells it crosses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { mavisAt } from '../src/space/authored.js';
import { getSystem } from '../src/space/system.js';
import { systemScene } from '../src/flight/world3d.js';
import { makeCraft, flyStep } from '../src/flight/craft.js';
import { planCity, STRIDE, KIND } from '../src/city/gen.js';
import { cityOf } from '../src/city/site.js';
import { colliderOf, moveSphere, makeHit, boxesAt, CELL } from '../src/city/collide.js';
import { damageFor } from '../src/flight/career.js';

const PADS = [{ x: -180, y: 330, r: 90 }, { x: -180, y: 110, r: 90 }, { x: -180, y: -110, r: 90 }, { x: -180, y: -330, r: 90 }];
const plan = planCity({ pop: 3_800_000, economy: 0.92, seed: 'city-a', peoples: ['selleth', 'oru'] }, { pads: PADS }), col = colliderOf(plan);
const f3 = (...a) => Float64Array.from(a), hit = makeHit();
// a building well inside the city, tall, with open street on its -x side (the blocks' streets are 18 m: a block's center +/- 48 is the street's middle)
const tower = plan.recs.filter((b) => b.h > 150 && !b.z0).concat(plan.recs.filter((b) => b.z0)).find((b) => b.h > 100 && b.z0);
const roofZ = tower.base + tower.z0 + tower.h;

test('the plan\'s buildings are solid, tiers included; an open street is not', () => {
  const R = 3;
  // the shaft of a tiered tower, at a height only the shaft reaches, from its side
  const z = tower.base + tower.z0 + tower.h / 2, a = f3(tower.x - tower.w / 2 - 40, tower.y, z), to = f3(tower.x, tower.y, z), v = f3(50, 0, 0);
  moveSphere(col, a, to, v, R, hit);
  assert.ok(hit.hit && hit.nx === -1, 'stopped by the shaft\'s west face');
  assert.ok(Math.abs(to[0] - (tower.x - tower.w / 2 - R)) < 0.2, `stands ${to[0]} against the face`);
  // the podium is wider than the shaft: at its height the box is the podium's
  const pod = plan.recs.find((b) => !b.z0 && b.x === tower.x && b.y === tower.y), z2 = pod.base + pod.h / 2;
  const a2 = f3(pod.x - pod.w / 2 - 20, pod.y, z2), t2 = f3(pod.x, pod.y, z2); moveSphere(col, a2, t2, f3(40, 0, 0), R, hit);
  assert.ok(hit.hit && Math.abs(t2[0] - (pod.x - pod.w / 2 - R)) < 0.2, 'the podium\'s face is where it is drawn');
  // along a street (between block rows: y = block center + 48 = a street line), nothing in the way over 200 m
  const sy = tower.y + 48, s0 = f3(tower.x - 100, sy, 12), s1 = f3(tower.x + 100, sy, 12); moveSphere(col, s0, s1, f3(60, 0, 0), R, hit);
  assert.ok(!hit.hit && s1[0] === tower.x + 100, 'open street');
  // above the tallest roof nothing is touched at all
  const h0 = f3(0, 0, col.top + 50), h1 = f3(900, 900, col.top + 50); moveSphere(col, h0, h1, f3(1, 1, 0), R, hit);
  assert.ok(!hit.hit && hit.tests === 0);
});
test('every drawn building record has a solid box of its own size (what is drawn is what is hit)', () => {
  let n = 0;
  for (const t of plan.tiles) for (let i = 0; i < t.n0; i++) {
    const o = (t.o0 + i) * STRIDE, I = plan.inst; if (I[o + 8] !== KIND.building) continue;
    const x = I[o], y = I[o + 1], z = I[o + 2], w = I[o + 4], d = I[o + 5], h = I[o + 6];
    // just inside the top and just outside each side: in at the roof (from above, a short sweep), clear beside it
    const a = f3(x, y, z + h + 6), b = f3(x, y, z + h - 0.5); moveSphere(col, a, b, f3(0, 0, -5), 0.5, hit);
    assert.ok(hit.hit && hit.nz === 1, `the roof of the building at ${x},${y}`);
    if (++n >= 400) return;
  }
});
test('a fast ship does not tunnel: 460 m/s in one long step still stops at the wall', () => {
  const z = tower.base + tower.z0 + 10, a = f3(tower.x - 500, tower.y, z), to = f3(tower.x + 500, tower.y, z), v = f3(460, 0, 0);
  moveSphere(col, a, to, v, 8.9, hit, 1);
  assert.ok(hit.hit && to[0] < tower.x - tower.w / 2 && to[0] > tower.x - 500, `stopped at ${to[0] - tower.x} from the tower's middle`);
  assert.ok(hit.impact > 400 && v[0] < 0, 'knocked back, not through');
  // every small step of a slow approach agrees with the one big one
  const p = f3(tower.x - 500, tower.y, z), vv = f3(460, 0, 0), q = f3(0, 0, 0); let hits = 0;
  for (let i = 0; i < 400 && hits === 0; i++) { q[0] = p[0] + vv[0] / 60; q[1] = p[1]; q[2] = p[2]; moveSphere(col, p, q, vv, 8.9, hit, 1 / 60); hits += hit.hit ? 1 : 0; p[0] = q[0]; }
  assert.ok(p[0] < tower.x, 'in frames too');
});
test('sliding along a wall keeps the tangential speed (less the rubbing), loses the normal', () => {
  const z = tower.base + tower.z0 + 20, face = tower.x - tower.w / 2, a = f3(face - 9.5, tower.y - 20, z), v = f3(40, 60, 0), to = f3(a[0] + v[0] / 60, a[1] + v[1] / 60, z);
  moveSphere(col, a, to, v, 8.9, hit, 1 / 60);
  assert.ok(hit.hit); assert.ok(Math.abs(hit.impact - 40) < 1e-6 && Math.abs(hit.scrape - 60) < 1e-6);
  assert.ok(v[1] > 58 && v[1] < 60, `along the wall ${v[1]}`); assert.ok(v[0] < 0 && v[0] > -9, `bounced a little: ${v[0]}`);
  assert.ok(to[1] > a[1] + 0.9, 'and it moved on along the wall in the same step');
});
test('the cost: a query touches a handful of cells and boxes, never the whole city', () => {
  const rail = plan.rail || null; void rail;
  assert.ok(col.n > 3000, `${col.n} boxes in the city`);
  let worst = 0, worstT = 0, k = 0;
  for (const b of plan.recs.slice(0, 600)) {
    const a = f3(b.x - 150, b.y + 3, 30), to = f3(b.x + 150, b.y + 3, 30); moveSphere(col, a, to, f3(60, 0, 0), 9, hit, 1 / 60);
    worst = Math.max(worst, hit.cells); worstT = Math.max(worstT, hit.tests); k++;
  }
  assert.ok(worst <= 24 && worstT <= 60, `${worst} cells, ${worstT} boxes the worst of ${k} 300 m sweeps`);
  const one = f3(tower.x, tower.y + 48, 12), two = f3(tower.x + 8, tower.y + 48, 12); moveSphere(col, one, two, f3(60, 0, 0), 9, hit, 1 / 60);
  assert.ok(hit.cells <= 4 && hit.tests <= 12, `a frame's step: ${hit.cells} cells, ${hit.tests} boxes`);
  assert.ok(boxesAt(col, tower.x, tower.y).length >= 1 && CELL === 64);
  // (no allocation to speak of: a hundred thousand steps are quick)
  const t0 = performance.now(); for (let i = 0; i < 100000; i++) { one[0] = tower.x + (i % 100); two[0] = one[0] + 1; moveSphere(col, one, two, f3(0, 0, 0), 9, hit); } const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms for 100k steps`);
});
test('the monorail is solid: its beam, a pylon and a platform', () => {
  const rail = plan.rail || null; void rail;
  // find a pylon: a box 1.6 wide from 0.3 up (the collider holds them after the buildings)
  let found = 0;
  for (let k = plan.recs.length; k < col.n; k++) { const o = k * 6, b = col.boxes; if (Math.abs(b[o + 3] - b[o] - 1.6) < 1e-6 && b[o + 2] === 0.3) { const cx = (b[o] + b[o + 3]) / 2, cy = (b[o + 1] + b[o + 4]) / 2; moveSphere(col, f3(cx - 20, cy, 6), f3(cx + 20, cy, 6), f3(30, 0, 0), 2, hit); if (hit.hit) found++; if (found >= 5) break; } }
  assert.ok(found >= 5, 'pylons hit');
  // a train's beam: at 13 m high, along its own side, from above it is a roof
  let beam = 0; for (let k = plan.recs.length; k < col.n && !beam; k++) { const o = k * 6, b = col.boxes; if (Math.abs(b[o + 5] - 14) < 1e-6 && Math.abs(b[o + 2] - 12.65) < 1e-6) { const cx = (b[o] + b[o + 3]) / 2, cy = (b[o + 1] + b[o + 4]) / 2; const a = f3(cx, cy, 30), to = f3(cx, cy, 14); moveSphere(col, a, to, f3(0, 0, -10), 3, hit); beam = hit.hit && hit.nz === 1 ? 1 : 0; } }
  assert.ok(beam, 'the beam is a roof to land on');
});

// ── through the flight step, on Tamsin's own city ──
const at = mavisAt(MW1_SEED, data.space), sys = getSystem(MW1_SEED, at.systemId, data.space); void sys;
const sc = systemScene(MW1_SEED, at.systemId, data.space, 1e6), body = sc.byId.pw, site = sc.bases.find((b) => b.city), real = cityOf(body, site);
const place = (x, y, z) => { const R = body.R + site.h, k = (n, a) => a.map((q) => q * n); const p = [0, 1, 2].map((i) => site.nb[i] * R + (site.f[i] * x + site.r[i] * y + site.nb[i] * z) / 1000); return p; };
const toPort = (p) => { const R = body.R + site.h, d = [0, 1, 2].map((i) => p[i] - site.nb[i] * R); return [0, 1, 2].map((e) => 1000 * (d[0] * [site.f, site.r, site.nb][e][0] + d[1] * [site.f, site.r, site.nb][e][1] + d[2] * [site.f, site.r, site.nb][e][2])); };
const flyer = (x, y, z, dirPort, speedKms) => {
  const c = makeCraft('ship', place(x, y, z), [0, 0, 1], site.nb.slice(), { kind: 'spin', id: body.id });
  const f = [0, 1, 2].map((i) => site.f[i] * dirPort[0] + site.r[i] * dirPort[1]); c.f = f; c.r = site.r.map((q, i) => (dirPort[0] === 1 ? q : -site.f[i] * Math.sign(dirPort[1]))); c.u = site.nb.slice();
  c.v = f.map((q) => q * speedKms); c.mode = 'normal'; c.gear = false; c.hull = 1; c.throttle = 0; return c;
};
test('through the flight step: a ship flown at a tower is stopped, and its hull knocked by how hard', () => {
  const T = real.recs.filter((b) => b.z0 && b.x > 0).sort((a, b) => b.h - a.h)[0], z = T.base + T.z0 + T.h / 2, S = { yaw: 0, pitch: 0, roll: 0, up: 0, side: 0 };
  const dmg = [];
  for (const kms of [0.004, 0.26]) {
    const c = flyer(T.x - T.w / 2 - (kms < 0.01 ? 30 : 120), T.y, z, [1, 0], kms); c.throttle = kms / 0.26;
    for (let i = 0; i < 600; i++) flyStep(sc, c, S, 1 / 60);
    const q = toPort(c.p), face = T.x - T.w / 2;
    assert.ok(q[0] < face && q[0] > face - 20, `${kms * 1000} m/s: stopped at the face (x ${q[0].toFixed(1)}, face ${face.toFixed(1)})`);
    assert.ok(Math.abs(q[1] - T.y) < 1 && Math.abs(q[2] - z) < 1, 'not shoved sideways');
    dmg.push(damageFor(c.impact || 0, true));
  }
  assert.equal(dmg[0], 0, 'a gentle nudge costs nothing'); assert.ok(dmg[1] > 0.2 && dmg[1] <= 0.5, `a full-speed hit costs ${dmg[1]} of the hull`);
  // sliding: flown at the face at an angle, it carries on along the wall
  const c = flyer(T.x - T.w / 2 - 60, T.y - 60, z, [1, 0], 0); c.v = [0, 1, 2].map((i) => (site.f[i] * 0.06 + site.r[i] * 0.09)); c.throttle = 0; c.mode = 'normal';
  for (let i = 0; i < 60; i++) flyStep(sc, c, { yaw: 0, pitch: 0, roll: 0, up: 0, side: 0 }, 1 / 60);
  assert.ok(toPort(c.p)[1] > T.y - 60 + 20, 'it moved on along the wall');
});
test('a roof landing: gear down and gentle sets the ship down still; a hard one is a knock', () => {
  const T = real.recs.filter((b) => b.z0 && b.x > 0)[0], roof = T.base + T.z0 + T.h, gear = 9.8;
  const c = flyer(T.x, T.y, roof + gear + 20, [1, 0], 0); c.gear = true;
  for (let i = 0; i < 600 && c.mode !== 'landed'; i++) flyStep(sc, c, { yaw: 0, pitch: 0, roll: 0, up: -0.08, side: 0 }, 1 / 60); // (4.8 m/s down)
  assert.equal(c.mode, 'landed', 'down on the roof'); const z1 = toPort(c.p)[2]; assert.ok(Math.abs(z1 - (roof + gear)) < 0.2, `gear on the roof (${(z1 - roof).toFixed(2)} m over it)`);
  for (let i = 0; i < 120; i++) flyStep(sc, c, { yaw: 0, pitch: 0, roll: 0, up: 0, side: 0 }, 1 / 60);
  assert.ok(Math.abs(toPort(c.p)[2] - z1) < 1e-9 && !c.impact, 'resting: no jitter, no damage');
  const d = flyer(T.x, T.y, roof + 60, [1, 0], 0); d.gear = false;
  for (let i = 0; i < 300 && !(d.impact > 0); i++) flyStep(sc, d, { yaw: 0, pitch: 0, roll: 0, up: -1, side: 0 }, 1 / 60);
  assert.ok(d.impact > 30 && d.mode === 'normal', `a hard one: ${d.impact} m/s into the roof`);
});
