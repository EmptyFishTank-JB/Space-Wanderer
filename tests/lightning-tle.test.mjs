// Superbolts and the sprites and elves over the big flashes (lightning3d.js 'super', tle3d.js; docs/lightning/RESEARCH.md sections 5-6): their rates against the deep flashes,
// where they are (the water deck; 250-350 km over the 1 bar level), what sets them off, their timing at 60 fps, and the same from the same seed at any frame rate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newFlash, flashStep, eachLit, thunderOf3d, lightsOf, kindOf, KINDS, SEG, HEAR_KM, superChance, deepChance, deepDist, SUPER } from '../src/flight/lightning3d.js';
import { eachTle, packTles, tlePlan, ELF, SPRITE, DEEP_STRONG } from '../src/flight/tle3d.js';
import { cloudBands } from '../src/flight/atmosphere.js';

const B = cloudBands({ id: 'test', referenceTempK: 165 / 0.8459677419354839 }, 24.8, 2); // (Mavis 1102's own deck heights: k = 1)
const R = 69000, OB = [R + 3, 0, 0];
/** A flash made and stepped until its first stroke lands (240 fps), from t0. */
function struck(o, t0 = 10) {
  const F = newFlash({ OB, R, B, ...o });
  for (let t = t0; F.strikeAt == null && t < t0 + 5; t += 1 / 240) flashStep(F, t);
  return F;
}
/** Every lit piece of its sprites and elves at time t (s after its first stroke). */
function tleAt(F, dt) {
  flashStep(F, F.strikeAt + dt);
  const out = [];
  eachTle(F, (a, b, hw, L, hue) => out.push({ a: [...a], b: [...b], hw, L, hue }));
  return out;
}

test('rates: a superbolt only under a strong storm, more toward the poles, well under 1 in 10 of the deep flashes; deep flashes as before', () => {
  assert.equal(deepChance(1), 0.005); assert.equal(deepChance(0.1), 0);
  for (let s = 0; s <= 1.0001; s += 0.05) for (let lat = -1.5; lat <= 1.5; lat += 0.1) {
    const p = superChance(s, lat);
    if (s < SUPER.minStorm) assert.equal(p, 0, `no superbolt under a weak storm (${s.toFixed(2)})`);
    else assert.ok(p > 0 && p <= 0.085 * deepChance(s), `${s.toFixed(2)} ${lat.toFixed(1)}: ${p} against deep ${deepChance(s)}`);
  }
  assert.ok(superChance(1, 1.2) > 3 * superChance(1, 0.1), 'more near the poles (Juno: most north of 40 degrees)');
  assert.equal(superChance(1, 1.2), superChance(1, -1.2), 'both poles alike');
  // (at 8 rolls a second under the strongest polar storm: one every few minutes, not every few seconds)
  const every = 1 / (8 * superChance(1, 1.5));
  assert.ok(every > 120 && every < 900, `one every ${every.toFixed(0)} s`);
  // the near kinds' roll never gives one (nor a deep flash, when near)
  for (let u = 0; u < 1; u += 0.001) { assert.notEqual(kindOf(u), 'super'); assert.ok(!['super', 'deep'].includes(kindOf(u, true))); }
  assert.equal(KINDS.super.share, 0);
});

test('a superbolt lies in the water deck, longer than a deep flash; put near you low down, out toward the horizon high up', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const F = struck({ seed, kind: 'super', dist: 12 }), zs = [];
    for (let o = 0; o < F.segs.length; o += SEG) zs.push(F.segs[o + 2], F.segs[o + 5]);
    const lo = Math.min(...zs), hi = Math.max(...zs);
    assert.ok(hi < B.low.mid - B.low.down && hi > B.water.mid - B.water.down, `super top ${hi.toFixed(1)} in the water deck`);
    assert.ok(lo > B.water.mid - 3.5 * B.water.down, `super foot ${lo.toFixed(1)}`);
    assert.ok(F.len >= KINDS.super.span[0] && F.len > KINDS.deep.span[1]);
  }
  for (let u = 0; u <= 1; u += 0.1) {
    assert.ok(Math.abs(deepDist(0, u) - (4 + 40 * u)) < 1e-12, 'near, as the deep flashes always were');
    const far = deepDist(150, u);
    assert.ok(far > 400 && far <= 900, `from 150 km up: ${far.toFixed(0)} km off`);
  }
});

test('a superbolt\'s timing: several strokes, the first holding a long continuing current, the cloud lit far wider; its thunder a long deep roll, heard only near', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const F = struck({ seed, kind: 'super', dist: 10 }), P = F.plan;
    assert.ok(P.strokes.length - 1 >= 3 && P.strokes.length - 1 <= 6, `${P.strokes.length - 1} re-strikes`);
    assert.ok(P.strokes[0].cc >= 0.22 && P.strokes[0].ccK >= 0.35, 'a long continuing current');
    assert.ok(P.strokes.slice(1).every((s) => s.peak >= 0.55), 'later strokes nearly as strong');
    // (still glowing up to 0.15 s on, under its continuing current, where a bolt's channel would have gone dim)
    const ph = flashStep(F, F.strikeAt + Math.min(0.15, P.strokes[0].cc * 0.4));
    assert.ok(ph.k > 0.18, `glowing ${ph.k.toFixed(2)}`);
    assert.ok(flashStep(F, F.strikeAt + 0.001).flash > 1.2, 'brighter than any other flash lights the cloud');
    assert.equal(flashStep(F, F.strikeAt + P.end + 0.01), null, 'over');
  }
  const S = struck({ seed: 3, kind: 'super', dist: 20 }), D = struck({ seed: 3, kind: 'deep', dist: 20 });
  flashStep(S, S.strikeAt + 0.001); flashStep(D, D.strikeAt + 0.001);
  const wide = (F) => Math.max(...lightsOf(F).map((L) => L.range));
  assert.ok(wide(S) >= 2 * wide(D) * 0.9 && wide(S) <= 90, `its spot ${wide(S).toFixed(0)} km against ${wide(D).toFixed(0)}`);
  // its thunder: heard from down between the decks (-45 km), not from the tops
  const low = [R - 45, 0, 0], th = thunderOf3d(S, low), dth = thunderOf3d(struck({ seed: 3, kind: 'deep', dist: 20, OB: low }), low);
  assert.ok(th && th.super && th.delay > 0 && th.delay < 30, `heard: ${th && th.delay.toFixed(1)} s (under 30 s: the sound's limit and the play test's)`);
  assert.ok(th.lp <= 110 && th.crack < 0.05 && th.dur > 8, `deep and long: lp ${th.lp}, ${th.dur.toFixed(1)} s`);
  if (dth) assert.ok(th.dur > dth.dur, 'longer than a deep flash\'s');
  assert.equal(thunderOf3d(S, OB), null, `from the tops it is past hearing (${HEAR_KM} km)`);
});

test('what sets them off: most superbolts, the strongest deep flashes only, never a bolt near you', () => {
  let sup = 0, deep = 0, near = 0;
  const N = 300;
  for (let seed = 1; seed <= N; seed++) {
    if (newFlash({ seed, kind: 'super', OB, R, B }).tle.length) sup++;
    if (newFlash({ seed, kind: 'deep', OB, R, B }).tle.length) deep++;
    for (const k of ['crawl', 'intra', 'down']) near += newFlash({ seed, kind: k, OB, R, B }).tle.length;
  }
  assert.ok(sup / N > 0.85, `superbolts with sprites or elves: ${sup}/${N}`);
  assert.ok(deep / N > 0.05 && deep / N < DEEP_STRONG, `deep flashes: ${deep}/${N}`);
  assert.equal(near, 0);
  // (chosen for a picture)
  const F = newFlash({ seed: 1, kind: 'super', OB, R, B, tle: 'elf' });
  assert.deepEqual(F.tle.map((e) => e.type), ['elf']);
  assert.deepEqual(newFlash({ seed: 1, kind: 'super', OB, R, B, tle: 'none' }).tle, []);
  assert.deepEqual(newFlash({ seed: 1, kind: 'super', OB, R, B, tle: 'both' }).tle.map((e) => e.type).sort(), ['elf', 'sprite']);
  // the flash lasts until the last of them has faded
  for (const e of F.tle) assert.ok(F.plan.end >= e.at + e.end);
});

test('placed high over the storm: sprites 230-350 km over the 1 bar level, elves a ring ~325-345 km up round the stroke; both scale with the giant\'s decks', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const S = struck({ seed, kind: 'super', dist: 20, tle: 'sprite' }), ev = S.tle[0];
    const pcs = tleAt(S, ev.at + 0.01);
    assert.ok(pcs.length > 20, `${pcs.length} pieces`);
    const zs = pcs.flatMap((p) => [p.a[2], p.b[2]]);
    assert.ok(Math.min(...zs) > 225 && Math.max(...zs) < 360, `sprite ${Math.min(...zs).toFixed(0)}..${Math.max(...zs).toFixed(0)} km`);
    assert.ok(pcs.some((p) => p.hue === 1) && pcs.some((p) => p.hue === 0), 'pink tops, blue-violet tendrils');
    assert.ok(pcs.filter((p) => p.hue === 0).every((p) => Math.max(p.a[2], p.b[2]) <= SPRITE.head[1] + 1), 'the tendrils hang below the heads');
    const off = Math.max(...pcs.map((p) => Math.hypot(p.a[0], p.a[1])));
    assert.ok(off < SPRITE.off[1] + 120, `within ${off.toFixed(0)} km of its flash`);
    const E = struck({ seed, kind: 'super', dist: 20, tle: 'elf' }), el = tleAt(E, 0.02), r = el.map((p) => Math.hypot(p.a[0], p.a[1]));
    assert.equal(el.length, 64);
    assert.ok(Math.max(...r) - Math.min(...r) < 12, 'a ring');
    assert.ok(el.every((p) => p.a[2] > ELF.z[0] - 15 && p.a[2] < ELF.z[1]), 'at the elves\' height (less the sphere\'s curve under it)');
    assert.ok(Math.max(...r) < ELF.r.super[1]);
  }
  // (a giant whose decks are twice as high: its sprites twice as high)
  const B2 = { ...B, k: 2 }, F2 = newFlash({ seed: 2, kind: 'super', OB, R, B: B2, dist: 20, tle: 'sprite' });
  for (let t = 10; F2.strikeAt == null; t += 1 / 240) flashStep(F2, t);
  const z2 = tleAt(F2, F2.tle[0].at + 0.01).flatMap((p) => [p.a[2], p.b[2]]);
  assert.ok(Math.min(...z2) > 450 && Math.max(...z2) < 720);
});

test('timing at 60 fps: an elf at once and seen 3 frames, a sprite a few to tens of ms after its stroke and seen several, its tops lingering longest', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const F = struck({ seed, kind: 'super', dist: 20, tle: 'both' }), elf = F.tle.find((e) => e.type === 'elf'), sp = F.tle.find((e) => e.type === 'sprite');
    assert.ok(elf.at >= 0 && elf.at < 0.001, 'an elf under a ms after its stroke');
    assert.ok(sp.at - F.plan.strokes[sp.stroke].t >= 0.003 && sp.at - F.plan.strokes[sp.stroke].t <= 0.075, `sprite lag ${((sp.at - F.plan.strokes[sp.stroke].t) * 1000).toFixed(0)} ms`);
    // (frames at 60 fps from any phase: how many show each)
    for (const ph of [0, 0.3, 0.7]) {
      let ne = 0, ns = 0;
      for (let i = 0; i < 60; i++) {
        const dt = (i + ph) / 60, pcs = tleAt(F, dt);
        if (dt >= elf.at && dt <= elf.at + elf.end && pcs.length) ne++;
        if (dt >= sp.at && dt <= sp.at + sp.hold && pcs.some((p) => p.L > 0.1)) ns++;
      }
      assert.ok(ne >= 3, `elf seen ${ne} frames`);
      assert.ok(ns >= 2, `sprite held ${ns} frames`);
    }
    // the tops outlast the tendrils
    const late = tleAt(F, sp.at + sp.hold + 0.06);
    const top = late.filter((p) => p.hue === 1).reduce((a, p) => Math.max(a, p.L), 0), ten = late.filter((p) => p.hue === 0).reduce((a, p) => Math.max(a, p.L), 0);
    assert.ok(top > ten, `tops ${top.toFixed(3)} > tendrils ${ten.toFixed(3)}`);
    assert.equal(tleAt(F, F.plan.end + 0.01).length, 0);
  }
});

test('the same from the same seed at any frame rate; none under a sunlit sky; packed after the flash\'s own rows', () => {
  const a = struck({ seed: 9, kind: 'super', dist: 30 }), b = struck({ seed: 9, kind: 'super', dist: 30 });
  assert.deepEqual(a.tle.map(({ geo, ...e }) => e), b.tle.map(({ geo, ...e }) => e));
  // (stepped at 30 fps and at 144 fps up to the same moment: the same pieces)
  const run = (fps) => { const F = newFlash({ seed: 9, kind: 'super', OB, R, B, dist: 30, tle: 'both' }); let t = 10; for (; F.strikeAt == null; t += 1 / fps) flashStep(F, t); for (; t < F.strikeAt + 0.06; t += 1 / fps) flashStep(F, t); return F; };
  const A = run(30), C = run(144), at = 0.07;
  assert.deepEqual(tleAt(A, at), tleAt(C, at));
  assert.ok(tleAt(A, at).length > 0);
  assert.notDeepEqual(tlePlan({ ...a, seed: 10 }, 'sprite')[0].x, tlePlan(a, 'sprite')[0].x);
  // a sunlit sky over it: nothing drawn
  const day = struck({ seed: 9, kind: 'super', dist: 30, tle: 'both', Ld: [1, 0, 0] }), night = struck({ seed: 9, kind: 'super', dist: 30, tle: 'both', Ld: [-1, 0, 0] });
  assert.equal(day.night, 0); assert.equal(night.night, 1);
  assert.equal(tleAt(day, 0.02).length, 0); assert.ok(tleAt(night, 0.02).length > 0);
  // packed for the card after the flash's rows, the pink pieces' half-width negative; a sprite seen level from the eye stands far over it
  const F = struck({ seed: 9, kind: 'super', dist: 300, tle: 'sprite', toward: [0, 1, 0] });
  flashStep(F, F.strikeAt + F.tle[0].at + 0.01);
  const out = new Float32Array(4096 * 8);
  const n = packTles([F], { OB, f: [0, 1, 0], r: [0, 0, -1], u: [1, 0, 0] }, out, 100);
  assert.ok(n > 20 && out.subarray(0, 800).every((x) => x === 0), `${n} rows from row 100`);
  let neg = 0, up = 0;
  for (let i = 100; i < 100 + n; i++) { if (out[i * 8 + 3] < 0) neg++; up += out[i * 8 + 1] / n; }
  assert.ok(neg > 0 && neg < n);
  assert.ok(up > 150000, `${(up / 1000).toFixed(0)} km over the eye`);
  let lit = 0; eachLit(F, () => lit++);
  assert.ok(lit > 0, 'its channel still drawn too');
});
