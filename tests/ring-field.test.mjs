// The field of rocks round the eye in a ring and the ring versions (docs/ring-rocks/README.md): ring-field.js, ring-version.js, rings.js on version 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { SHELLS, LAW, FADE_PX, FOCAL_REF, MAX_ROWS, SOLID_D, STRIDE, F, BORN_FRAMES, reachKm, cumAbove, sizeAt, structDensity, fieldOf, columnOf, planField, fieldSolidsNear, lodPlanR, shapeFor, runsOf } from '../src/flight/ring-field.js';
import { ringOf, ringLocal, ringDensity, rocksNear, sitesIn, ringFieldAt, fieldSites, FIELD_KM } from '../src/flight/rings.js';
import { ringRockPool, SHAPES, kindOf } from '../src/flight/ring-rock-shapes.js';
import { RING_V1, RING_V2, defaultRingVersion, setDefaultRingVersion, ringVersionOf, packRingPins, applyRingPins, reconcileRingPins } from '../src/flight/ring-version.js';
import { cardGeom } from '../src/flight/ring-structure.js';
import { beltClusters } from '../src/flight/belts.js';
import { ringBandAt, ringGapAt } from '../src/render/celestial.js';

const shapes = ringRockPool(0).shapes;
/** A ringed generated world (Ker 3867 h, its Saturn-like made rings and a resource site), and Saturn. */
function scenes() {
  const s = fresh('ring-field'), seed = s.space.galaxySeed;
  const ker = systemScene(seed, 'mw1:-1.0.0.3', data.space, 0), sol = systemScene(seed, 'real:sol', data.space, 0);
  return { ker, sol, kerRing: ringOf(ker, ker.byId.p6), satRing: ringOf(sol, sol.byId.saturn) };
}
const densest = (ring) => { let best = -1, at = 0; for (let x = ring.inner; x < ring.outer; x += (ring.outer - ring.inner) / 3000) { const d = structDensity(ring, x); if (d > best) { best = d; at = x; } } return at; };
const view = (f, r, u, t = 0) => ({ f, r, u, focal: FOCAL_REF, W: 320, H: 180, t });

test('the shells: an octave of sizes each, 0.5 m to 2 km, contiguous, the law\'s density where a frame can hold it, thinned below', () => {
  assert.equal(SHELLS[0].dMin, 0.5);
  assert.equal(SHELLS[SHELLS.length - 1].dMax, 2048);
  for (let s = 1; s < SHELLS.length; s++) assert.equal(SHELLS[s].dMin, SHELLS[s - 1].dMax);
  for (const S of SHELLS) { assert.ok(S.n > 0 && S.n <= S.law + 1e-12); assert.ok(Math.abs(S.C - reachKm(S.dMax) / 4) < 1e-12); }
  assert.ok(SHELLS[0].thinned && !SHELLS[SHELLS.length - 1].thinned, 'the pebbles thinned to the budget, the big bodies the true law');
  assert.ok(FIELD_KM >= reachKm(SHELLS[SHELLS.length - 1].dMax), 'rings.js FIELD_KM covers the biggest shell');
  // the broken power law: q 2.2 under the knee, 3.2 over it, continuous
  assert.ok(Math.abs(cumAbove(LAW.knee) - 1) < 1e-12);
  assert.ok(Math.abs(Math.log(cumAbove(8) / cumAbove(4)) / Math.log(0.5) - LAW.qSmall) < 1e-9);
  assert.ok(Math.abs(Math.log(cumAbove(64) / cumAbove(32)) / Math.log(0.5) - LAW.qBig) < 1e-9);
  // sizes drawn by the law: within the octave, increasing, the median nearer the small end
  for (const S of SHELLS) {
    let last = 0;
    for (let u = 0; u <= 1.0001; u += 0.05) { const D = sizeAt(Math.min(1, u), S.dMin, S.dMax); assert.ok(D >= S.dMin - 1e-9 && D <= S.dMax + 1e-9 && D >= last); last = D; }
    assert.ok(sizeAt(0.5, S.dMin, S.dMax) < (S.dMin + S.dMax) / 2);
  }
  // a rock is drawn out to where it is FADE_PX[0] px at the 1X picture
  assert.ok(Math.abs((10 * FOCAL_REF) / (reachKm(10) * 1000) - FADE_PX[0]) < 1e-9);
});

test('the same rocks always in the same places: a column is its seed\'s; the field\'s density is the ring\'s structure, none in its gaps', () => {
  const { ker, kerRing } = scenes();
  const S = fieldOf(kerRing, ker), x = densest(kerRing);
  const i = Math.floor(x / SHELLS[3].C), a = columnOf(kerRing, S, 3, i, 2).rocks;
  // made afresh in another field state: the same numbers
  const S2 = { ...S, cols: new Map() };
  assert.deepEqual([...columnOf(kerRing, S2, 3, i, 2).rocks], [...a]);
  assert.ok(a.length / STRIDE > 3, `${a.length / STRIDE} rocks in a densest column`);
  const half = S.thick / 2;
  for (let k = 0; k < a.length; k += STRIDE) {
    assert.ok(a[k + F.D] >= SHELLS[3].dMin && a[k + F.D] <= SHELLS[3].dMax);
    assert.ok(Math.abs(a[k + F.Z]) <= half + 1e-9, 'in the ring\'s layer');
    assert.ok(a[k + F.SHAPE] >= 0 && a[k + F.SHAPE] < SHAPES && a[k + F.MAT] >= 0 && a[k + F.MAT] < 5);
    assert.ok(Math.abs(Math.hypot(a[k + F.AX], a[k + F.AY], a[k + F.AZ]) - 1) < 1e-9);
    for (const c of [F.R, F.G, F.B, F.FROST]) assert.ok(a[k + c] >= 0 && a[k + c] <= 1);
  }
  // in a gap of the made table: nothing
  const G = cardGeom(kerRing.geom), gap = G.gaps.find((g) => (g.outer - g.inner) * kerRing.body.R > 3 * SHELLS[0].C);
  if (gap) { const xm = ((gap.inner + gap.outer) / 2) * kerRing.body.R; assert.equal(structDensity(kerRing, xm), 0); assert.ok(ringGapAt(G, xm / kerRing.body.R)); }
  assert.equal(structDensity(kerRing, kerRing.inner * 0.9), 0);
  assert.equal(structDensity(kerRing, kerRing.outer * 1.1), 0);
  // Saturn's: its real bands' own (the Cassini Division thinner than the B ring)
  const { satRing } = scenes(), R = satRing.body.R;
  assert.ok(structDensity(satRing, 105000) > structDensity(satRing, 119000) * 3, 'the B ring over the Cassini Division');
  assert.equal(ringBandAt(cardGeom(satRing.geom), 105000 / R).name, 'B ring');
});

test('a frame\'s plan: within the view and the budget, each rock in the LODs its size asks for, crossfades and fade-ins by a screen door, new columns fading in', () => {
  const { ker, kerRing } = scenes();
  const S = fieldOf(kerRing, ker); S.cols.clear(); S.frame = 0;
  const x = densest(kerRing), L = { x, y: 0, z: 0 };
  const f = v3.norm(v3.add(v3.mul(kerRing.e2, 1), v3.mul(kerRing.axis, 0.05))), u0 = kerRing.axis, r = v3.norm(v3.cross(f, u0)), u = v3.cross(r, f);
  let P;
  for (let k = 0; k < 120; k++) P = planField(kerRing, S, L, view(f, r, u, k / 60), shapes, { clock: () => 0, makeMs: 1e9 });
  assert.ok(P.rows.length > 300 && P.rows.length <= MAX_ROWS, `${P.rows.length} rows`);
  assert.equal(P.rows.length, P.runs.reduce((a, rn) => a + rn.count, 0));
  for (const rn of P.runs) for (let k = rn.first; k < rn.first + rn.count; k++) assert.equal(P.rows[k].lod, rn.lod);
  let fadeIn = 0, pairs = 0;
  const seen = new Map();
  for (const w of P.rows) {
    const zc = v3.dot(w.rel, f);
    assert.ok(zc > -w.D, 'not behind the eye');
    assert.ok(Math.abs(w.fade) <= 1);
    const pxRef = (w.D * FOCAL_REF) / Math.hypot(...w.rel);
    assert.ok(pxRef >= FADE_PX[0] - 1e-9, 'none under the floor');
    if (w.fade > 0 && pxRef < FADE_PX[1]) fadeIn++;
    const key = w.rel.join(',');
    if (seen.has(key)) { pairs++; const o = seen.get(key); assert.ok(Math.abs(o.fade + w.fade) < 1e-12 && Math.abs(o.lod - w.lod) === 1, 'a crossfade: two LODs, complementary screen doors'); } else seen.set(key, w);
  }
  assert.ok(fadeIn > 0 && pairs > 0, `${fadeIn} fading in, ${pairs} crossfading`);
  // a column made this frame comes in over BORN_FRAMES frames, never at once
  S.cols.clear();
  const first = planField(kerRing, S, L, view(f, r, u), shapes, { clock: () => 0, makeMs: 1e9 });
  for (const w of first.rows) assert.ok(w.fade > 0 && w.fade <= 1 / BORN_FRAMES + 1e-9, 'a new column: a thirty-sixth of its pixels');
  // the making budget: past it, the rest of the columns wait for the next frames
  S.cols.clear();
  let t = 0;
  const few = planField(kerRing, S, L, view(f, r, u), shapes, { clock: () => (t += 1), makeMs: 3 });
  assert.ok(few.made <= 4 && few.waiting > 0);
  // the budget of rows: the smallest on the screen go first
  const by = [[{ px: 5 }, { px: 1 }], [{ px: 9 }], [], []], R = runsOf(by, 0, 3, 2);
  assert.deepEqual(R.rows.map((w) => w.px), [5, 9]);
  assert.equal(R.cut, 1);
});

test('LODs as the ground\'s rock pool chooses them, a band of crossfade; shapes by size: small fragments shards and potatoes, big bodies rubble piles and binaries', () => {
  const err = shapes[0].err;
  assert.equal(lodPlanR(err, 5, 10, 1000).lod, 0, 'near: the finest');
  assert.equal(lodPlanR(err, 5, 1e7, 230).lod, 3, 'far: the coarsest');
  let band = 0;
  for (let d = 10; d < 1e6; d *= 1.05) { const p = lodPlanR(err, 5, d, 230); if (p.other != null) { band++; assert.equal(p.other, p.lod + 1); assert.ok(p.t > 0 && p.t <= 1); } }
  assert.ok(band > 0);
  const tally = (D) => { const c = {}; for (let k = 0; k < 400; k++) { const i = shapeFor(D, (k * 0.618) % 1, (k * 0.377) % 1); c[kindOf(i)] = (c[kindOf(i)] || 0) + 1; } return c; };
  const small = tally(2), big = tally(1500);
  assert.ok((small.shard || 0) > (big.shard || 0) && (big.rubble || 0) > (small.rubble || 0) && (big.binary || 0) > (small.binary || 0));
});

test('ring version 2: the solid rocks are the field\'s bodies 20 m and up, the same wherever you come at them from; version 1 keeps today\'s', () => {
  const { ker, kerRing } = scenes();
  setDefaultRingVersion(null);
  assert.equal(defaultRingVersion(''), RING_V2);
  assert.equal(defaultRingVersion('?ringv=1'), RING_V1);
  assert.equal(ringVersionOf(kerRing), RING_V2);
  const site = sitesIn(ker, ker.byId.p6)[0], W = site.p;
  const a = rocksNear(kerRing, W, 3), b = rocksNear(kerRing, v3.add(W, v3.mul(kerRing.e1, 0.5)), 3);
  assert.ok(a.length > 30, `${a.length} solid rocks round the site`);
  for (const k of a) { assert.ok(k.field && k.r >= SOLID_D / 2000 - 1e-12 && k.d <= 3 + k.r); assert.ok(k.look && k.look.shape >= 0); }
  const ids = new Map(b.map((k) => [k.id, k]));
  const shared = a.filter((k) => ids.has(k.id));
  assert.ok(shared.length > a.length / 3);
  for (const k of shared) { const o = ids.get(k.id); assert.ok(v3.len(v3.sub(o.p, k.p)) < 1e-9 && o.r === k.r && o.seed === k.seed); }
  // the same rocks the card's field draws: every solid one is a rock of a column
  const S = fieldOf(kerRing, ker), L = ringLocal(kerRing, W), k0 = a[0], [, , s, i, j, n] = k0.id.split(':');
  const col = columnOf(kerRing, S, +s.slice(1), +i, +j).rocks;
  assert.ok(Math.abs(col[+n * STRIDE + F.X] - k0.l[0]) < 1e-9 && Math.abs(col[+n * STRIDE + F.D] / 2000 - k0.r) < 1e-12);
  void L;
  // thicker round the resource site than across the ring at the same density
  const plainAt = (() => { for (let a2 = 0.3; a2 < 6; a2 += 0.2) { const p = [Math.cos(a2) * Math.hypot(site.local[0], site.local[1]), Math.sin(a2) * Math.hypot(site.local[0], site.local[1]), 0]; if (Math.hypot(p[0] - site.local[0], p[1] - site.local[1]) > 80) return p; } })();
  const Wp = v3.add(kerRing.body.c, v3.add(v3.add(v3.mul(kerRing.e1, plainAt[0]), v3.mul(kerRing.e2, plainAt[1])), [0, 0, 0]));
  assert.ok(a.length > rocksNear(kerRing, Wp, 3).length * 1.3, 'more round the site');
  assert.deepEqual(fieldSites(ker, kerRing).map((x) => x.id), sitesIn(ker, ker.byId.p6).map((x) => x.id));
  // version 1: today's rocks (rocksNear's own cells, 30 to 670 m across), its density the noise bands
  setDefaultRingVersion(RING_V1);
  const v1 = rocksNear(kerRing, W, 3, [site]);
  assert.ok(v1.length > 0 && v1.every((k) => !k.field && k.id.split(':').length === 5));
  assert.notEqual(ringDensity(kerRing, densest(kerRing)), structDensity(kerRing, densest(kerRing)));
  setDefaultRingVersion(null);
});

test('the versions\' pins: a ring a craft is in keeps the version it was saved on (a save from before: 1) until no craft of yours is in it', () => {
  const { ker, kerRing } = scenes();
  setDefaultRingVersion(null);
  const body = kerRing.body, inRing = { ring: kerRing };
  const session = { systemId: 'mw1:-1.0.0.3', scene: ker, ship: { id: 'ship' }, skiff: null };
  let where = inRing;
  const at = (c) => (c === session.ship ? where : null);
  // a save from before ring versions, the ship in the ring: version 1 there
  applyRingPins(session, undefined, at);
  assert.equal(body.ringVersion, RING_V1);
  assert.equal(ringVersionOf(ringOf(ker, body)), RING_V1);
  assert.deepEqual(packRingPins(session, at), { pins: { 'mw1:-1.0.0.3:p6': RING_V1 } });
  // still in it: kept; out of it: the default
  assert.deepEqual(reconcileRingPins(session, at, (id) => ker.byId[id]), []);
  where = null;
  assert.deepEqual(reconcileRingPins(session, at, (id) => ker.byId[id]), ['p6']);
  assert.equal(body.ringVersion, undefined);
  assert.equal(ringVersionOf(ringOf(ker, body)), RING_V2);
  assert.equal(packRingPins(session, at), null);
  // a save written since: its version
  where = inRing;
  applyRingPins(session, { pins: { 'mw1:-1.0.0.3:p6': RING_V2 } }, at);
  assert.equal(body.ringVersion, RING_V2);
  where = null; reconcileRingPins(session, at, (id) => ker.byId[id]);
});

test('the ring a field is drawn for: within its reach of the layer and the edges, the nearest; a belt\'s cluster too', () => {
  const { sol, satRing } = scenes();
  const R = satRing.body.R, P = (rr, z) => v3.add(satRing.body.c, v3.add(v3.mul(satRing.e1, rr), v3.mul(satRing.axis, z)));
  assert.equal(ringFieldAt(sol, P(2.1 * R, 1)).ring.body.id, 'saturn');
  assert.equal(ringFieldAt(sol, P(2.1 * R, FIELD_KM + 10)), null);
  const c = beltClusters(sol)[0];
  assert.ok(c, 'Sol has belt clusters');
  const at = ringFieldAt(sol, v3.add(c.p, [1, 1, 0.2]));
  assert.ok(at && at.ring.cluster && at.cluster === c);
});
