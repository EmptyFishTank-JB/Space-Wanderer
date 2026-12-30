// Each giant's own lightning (lightning3d.js GIANT_LIGHTNING, docs/lightning/RESEARCH.md sections 7-8): the ice giants' deep flashes far below under any sky, the channel
// crossing the gap when near, rarely a superbolt; walking lightning (spider lightning and megaflashes) that creeps across the sky re-lit by its recoils; and the deck's old
// flickers made real hidden flashes, heard when near, lit through the bolt glow, the real bolts first in the slots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newFlash, flashStep, eachLit, lightsOf, thunderOf3d, KINDS, SEG, HEAR_KM, GIANT_LIGHTNING, lightningOf, polarK, bgChance, bgDist, GAP_KM, spiderChance, spiderDist, recoilPlan, cloudGlows, glowLight, glowThunder, GLOW, flashPlan, superChance } from '../src/flight/lightning3d.js';
import { flashSources, MAX_FLASH } from '../src/flight/gpu-air.js';
import { cloudBands } from '../src/flight/atmosphere.js';
import { lookOfAny } from '../src/render/looks.js';

const B = cloudBands({ id: 'test', referenceTempK: 165 / 0.8459677419354839 }, 24.8, 2), R = 69000, OB = [R + 3, 0, 0];
const ICE = lookOfAny({ look: 'mavis_ice' }).weather, Bi = cloudBands(ICE, 4.98), Ri = 29113;
function run(o, B0 = B, R0 = R, OB0 = OB, until = 25, fps = 60) {
  const F = newFlash({ OB: OB0, R: R0, B: B0, ...o }), frames = [];
  for (let t = 10; t < 10 + until; t += 1 / fps) { const ph = flashStep(F, t); frames.push({ t, ph: ph && { ...ph } }); if (!ph && F.strikeAt != null) break; }
  return { F, frames };
}

test('each giant its own: Mavis 1102 and the gas giants keep the storm\'s rolls; the ice giants a background far below, Uranus\'s (and the ice giant\'s) about three times Neptune\'s', () => {
  assert.equal(lightningOf({ id: 'mavis' }).bg, 0);
  assert.equal(lightningOf({ id: 'jupiter' }), GIANT_LIGHTNING.gas);
  assert.equal(lightningOf(ICE), GIANT_LIGHTNING.uranus);
  assert.equal(lightningOf({ id: 'gen:pk', referenceTempK: 70 }), GIANT_LIGHTNING.ice);
  const U = GIANT_LIGHTNING.uranus.bg, N = GIANT_LIGHTNING.neptune.bg;
  assert.ok(U / N > 2 && U / N < 4, 'Voyager 2: Uranus\'s sferics more common than Neptune\'s');
  // (8 rolls a second: at the equator one every ~30 s, toward the poles one every ~8 s, more under a storm)
  const every = (lat, storm = 0) => 1 / (8 * bgChance(GIANT_LIGHTNING.uranus, lat, storm));
  assert.ok(every(0) > 25 && every(0) < 40, `equator ${every(0).toFixed(0)} s`);
  assert.ok(every(1.3) > 6 && every(1.3) < 10, `pole ${every(1.3).toFixed(1)} s`);
  assert.ok(every(0, 1) < every(0) / 2.5, 'more under a storm');
  assert.equal(bgChance(GIANT_LIGHTNING.gas, 1, 1), 0);
  assert.equal(polarK(1.2), polarK(-1.2));
  assert.ok(Math.abs(polarK(1.3) / polarK(0) - superChance(1, 1.3) / superChance(1, 0)) < 1e-9, 'the same polar weighting as Mavis 1102\'s superbolts');
});

test('the background flashes: mostly far off and far below, in the ice giant\'s lower decks; a near one may show its channel crossing the gap', () => {
  const ds = Array.from({ length: 200 }, (_, i) => bgDist((i + 0.5) / 200)).sort((a, b) => a - b);
  assert.ok(ds[0] >= 30 && ds[199] <= 400 && ds[100] > 180, `median ${ds[100].toFixed(0)} km`);
  assert.ok(ds.filter((d) => d < GAP_KM).length > 10, 'now and then a nearer one');
  const OBi = [Ri - 40 * Bi.k, 0, 0]; // (between the main deck and the NH4SH deck)
  for (const seed of [1, 2, 3]) {
    const { F } = run({ seed, kind: 'gap', dist: 50 }, Bi, Ri, OBi), zs = [];
    for (let o = 0; o < F.segs.length; o += SEG) zs.push(F.segs[o + 2], F.segs[o + 5]);
    const hi = Math.max(...zs), lo = Math.min(...zs);
    assert.ok(hi < Bi.low.mid && hi > Bi.low.mid - Bi.low.down * 1.5, `gap from under the NH4SH deck: ${hi.toFixed(0)} km (deck ${Bi.low.mid.toFixed(0)})`);
    assert.ok(lo < Bi.water.mid + Bi.water.up * 1.5 && lo > Bi.water.mid - Bi.water.down * 2, `to the water deck: ${lo.toFixed(0)} km (deck ${Bi.water.mid.toFixed(0)})`);
    assert.ok(F.len > 30, `the ice giant's gap is wide: ${F.len.toFixed(0)} km`);
    // (far under you: too far to hear unless near; its glow spread on the NH4SH deck's top)
    const deep = run({ seed, kind: 'deep', dist: 200 }, Bi, Ri, OBi).F;
    assert.equal(thunderOf3d(deep, OBi), null, 'a far one is silent');
  }
});

test('walking lightning: a spider walks 10-60 km over ~0.5-3 s, its branches lit in turn, the path behind it re-lit by recoils; a megaflash 100-700 km over seconds', () => {
  for (const seed of [2, 5, 8]) {
    const { F, frames } = run({ seed, kind: 'spider', dist: 15 });
    const walk = F.strikeAt - F.born - F.plan.pre;
    assert.ok(F.len >= 10 && F.len <= 60);
    assert.ok(walk > 0.25 && walk < 4, `spider ${F.len.toFixed(0)} km walks ${walk.toFixed(2)} s`);
    assert.ok(Math.abs(F.top - (B.deck.mid - 0.8 * B.deck.down)) < 1.5 || Math.abs(F.top - (B.deck.mid + 0.3 * B.deck.up)) < 1, 'along the deck\'s base or through its towers');
    // (the walk: the front moves on, and recoils flash during it)
    const lead = frames.filter((f) => f.ph && f.ph.phase === 'leader');
    assert.ok(lead.length > 10 && lead[lead.length - 1].ph.front > lead[0].ph.front + 0.5);
    assert.ok(lead.some((f) => f.ph.kc > 0.3), 'a recoil re-lights the path');
    // (lit stretches grow as it walks; a band of lights moving with it)
    const at = (i) => { const q = { ...F, ph: lead[i].ph }; let n = 0; eachLit(q, () => n++); return { n, L: lightsOf(q) }; };
    const early = at(Math.floor(lead.length * 0.2)), late = at(lead.length - 2);
    assert.ok(late.n > early.n, `${early.n} -> ${late.n} stretches`);
    assert.ok(late.L.length >= 2, 'the cloud lit in a band behind the tip');
  }
  const sizes = [], walks = [];
  for (let seed = 1; seed <= 12; seed++) { const F = newFlash({ seed, kind: 'mega', OB, R, B, dist: 60 }); sizes.push(F.len); walks.push(F.len / KINDS.mega.speed); }
  assert.ok(Math.min(...sizes) >= 100 && Math.max(...sizes) <= 700 && sizes.filter((s) => s < 250).length > 6, sizes.map((s) => s.toFixed(0)).join(','));
  assert.ok(700 / KINDS.mega.speed > 15 && 700 / KINDS.mega.speed < 20, 'the longest walks ~17 s (the 2020 record\'s 17.1 s)');
  const rp = recoilPlan(9, 10);
  assert.ok(rp.length > 15 && rp.every((r, i) => !i || r.at > rp[i - 1].at), 'recoils spread through the walk');
  // (rolled: in a storm, and the ice giant's background; a megaflash a few in a hundred)
  assert.equal(spiderChance(GIANT_LIGHTNING.gas, 0.1, 0), 0, 'Mavis 1102: storms only');
  assert.ok(spiderChance(GIANT_LIGHTNING.gas, 1, 0) > 0 && spiderChance(GIANT_LIGHTNING.uranus, 0, 0) > 0);
  assert.ok(spiderDist('spider', 0) >= 5 && spiderDist('mega', 1) <= 200);
  // (its thunder: a long roll, the crack softened)
  const { F } = run({ seed: 4, kind: 'spider', dist: 6 }), th = thunderOf3d(F, OB);
  assert.ok(th && th.walk && th.dur > 3, `rumble ${th && th.dur.toFixed(1)} s`);
});

test('the deck\'s hidden flashes: real flash timing, the same at any moment asked, as many lit as the old flickers, more in a storm; heard only when near', () => {
  const P = flashPlan('intra', 77); P.lead = 0.06;
  assert.ok(glowLight(P, 0.5 * P.pre) > 0 && glowLight(P, 0.5 * P.pre) < 0.13, 'the glow before the leader');
  assert.ok(glowLight(P, P.pre + P.lead + 0.001) > 0.8, 'the stroke');
  assert.equal(glowLight(P, P.pre + P.lead + P.end + 0.01), -1, 'over');
  const count = (storm) => { let n = 0; for (let i = 0; i < 300; i++) n += cloudGlows({ OB, R, B, t: 50 + i / 30, storm }).length; return n / 300; };
  const calm = count(0), stormy = count(1);
  assert.ok(calm > 6 && calm < 20, `calm: ${calm.toFixed(1)} a frame (~14: the old flickers' look near you kept, RESEARCH.md section 9)`);
  assert.ok(stormy > 2.5 * calm && stormy < 60, `storm: ${stormy.toFixed(1)} a frame`);
  const a = cloudGlows({ OB, R, B, t: 77.3, storm: 0.5 }).map((g) => g.k), b = cloudGlows({ OB, R, B, t: 77.3, storm: 0.5 }).map((g) => g.k);
  assert.deepEqual(a, b);
  for (const G of cloudGlows({ OB, R, B, t: 77.3, storm: 1 })) {
    const r = Math.hypot(...G.p);
    assert.ok(r < R + B.deck.mid - 1.9 && r > R + B.deck.mid - 8.1, 'buried in the main deck');
    assert.ok(G.k <= GLOW.kmax && G.range > 0);
  }
  const near = cloudGlows({ OB, R, B, t: 77.3, storm: 1, within: HEAR_KM });
  assert.ok(near.every((g) => g.d <= HEAR_KM));
  const far = { p: [R, 60, 0], d: 60, seed: 3 };
  assert.equal(glowThunder(far, OB), null);
  const th = glowThunder({ p: [R - 4, 5, 0], d: 8, seed: 3 }, OB);
  assert.ok(th && th.hidden && th.loud < 1 && th.bins.length > 0, 'faint thunder near');
});

test('the card\'s slots: the real bolts first, the hidden flashes after, every one through the bolt glow, never more than MAX_FLASH', () => {
  const Fm = { R, B, OB, t: 33.4, T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1], stormsAt: (w) => [[1, 0, 0, 0.000004, 0.8], [0.99, 0.1, 0, 0.000004, 0.6]] };
  const bolt = { b3: true, lightsB: [{ p: [R - 8, 3, 0], range: 6, k: 0.2 }, { p: [R - 9, 3, 0], range: 6, k: 0.1 }] };
  let filled = 0;
  for (let i = 0; i < 60; i++) {
    const { data, n } = flashSources({ ...Fm, t: 33.4 + i / 7 }, [bolt], null, 1);
    assert.ok(n >= 2 && n <= MAX_FLASH);
    assert.equal(data[0], R - 8); assert.equal(data[8], R - 9);
    for (let j = 0; j < n; j++) assert.equal(data[j * 8 + 5], 1);
    filled += n;
  }
  assert.ok(filled / 60 > 6, `the slots used: ${(filled / 60).toFixed(1)} a frame in a storm`);
});
